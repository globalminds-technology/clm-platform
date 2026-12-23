import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { STSClient, AssumeRoleCommand, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import {
  SSMClient,
  SendCommandCommand,
  GetCommandInvocationCommand,
  DescribeInstanceInformationCommand,
} from '@aws-sdk/client-ssm';
import { GatewaysService } from './gateways.service';
import { SsmInstallDto, SsmStatusDto } from './dto/ssm-install.dto';

export interface SsmInstallResult {
  gatewayId: string;
  commandId: string;
  instanceId: string;
}
export interface SsmStatusResult {
  /** Pending | InProgress | Success | Failed | TimedOut | Cancelled ... (AWS values) */
  status: string;
  done: boolean;
  ok: boolean;
  output: string;
}

/**
 * Installs the substation on an EXISTING EC2 instance with AWS Systems Manager Run Command,
 * so nobody has to open a terminal. CertFlow assumes the customer's IAM role (with the tenant id
 * as ExternalId) for a few minutes, sends one shell command, and reads back its result.
 */
@Injectable()
export class SsmInstallService {
  private readonly logger = new Logger(SsmInstallService.name);

  constructor(private readonly gateways: GatewaysService) {}

  private async ssmClient(roleArn: string, region: string, tenantId: string): Promise<SSMClient> {
    let creds;
    try {
      const res = await new STSClient({ region }).send(
        new AssumeRoleCommand({
          RoleArn: roleArn,
          RoleSessionName: `certflow-ssm-${Date.now()}`,
          DurationSeconds: 900,
          ExternalId: tenantId, // the role's trust policy should require this value
        }),
      );
      creds = res.Credentials;
    } catch (e: any) {
      this.logger.warn(`AssumeRole failed for ${roleArn}: ${e?.message}`);
      throw new BadRequestException(
        `CertFlow could not use the role ${roleArn}. Check its trust policy (it must trust CertFlow and, if you set one, require the External ID shown on this page). AWS said: ${e?.message}`,
      );
    }
    if (!creds?.AccessKeyId || !creds.SecretAccessKey || !creds.SessionToken) {
      throw new BadRequestException('AWS returned no temporary credentials for that role.');
    }
    return new SSMClient({ region, credentials: { accessKeyId: creds.AccessKeyId, secretAccessKey: creds.SecretAccessKey, sessionToken: creds.SessionToken } });
  }

  /** What the customer needs to put in their IAM role: who to trust and the External ID. */
  async setup(tenantId: string): Promise<{ principalArn: string | null; externalId: string }> {
    let principalArn: string | null = null;
    try {
      principalArn = (await new STSClient({ region: process.env.AWS_REGION || 'us-east-1' }).send(new GetCallerIdentityCommand({}))).Arn ?? null;
    } catch {
      /* the backend has no AWS identity here; the page then asks the administrator for it */
    }
    return { principalArn, externalId: tenantId };
  }

  async install(tenantId: string, dto: SsmInstallDto): Promise<SsmInstallResult> {
    const ssm = await this.ssmClient(dto.awsRoleArn, dto.region, tenantId);

    // The instance must be known to Systems Manager (agent running + instance role attached).
    try {
      const info = await ssm.send(new DescribeInstanceInformationCommand({ Filters: [{ Key: 'InstanceIds', Values: [dto.instanceId] }] }));
      const row = info.InstanceInformationList?.[0];
      if (!row || row.PingStatus !== 'Online') {
        throw new BadRequestException(
          `Instance ${dto.instanceId} is not online in AWS Systems Manager. Attach an instance role with the AmazonSSMManagedInstanceCore policy, make sure the SSM agent is running (Amazon Linux has it), wait a few minutes, then try again.`,
        );
      }
      if (row.PlatformType && row.PlatformType !== 'Linux') throw new BadRequestException('Only Linux instances are supported here.');
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException(`Could not check the instance in Systems Manager: ${e?.message}. The role needs ssm:DescribeInstanceInformation.`);
    }

    // Token + gateway record, then the one command that installs and enrolls.
    const enrolled = await this.gateways.createEnrollmentToken(tenantId, {
      name: dto.name,
      locationType: 'AWS' as any,
      region: dto.region,
      mainGatewayId: dto.mainGatewayId,
    } as any);
    const base = String((enrolled as any).installCommand || '');
    if (!base.includes('--download-base')) {
      throw new BadRequestException('The platform has no substation download address set (SUBSTATION_RELEASE_* on the backend), so it cannot install anything yet.');
    }
    const command = base.replace('| sudo bash', '| bash'); // Run Command already runs as root

    let sent;
    try {
      sent = await ssm.send(
        new SendCommandCommand({
          InstanceIds: [dto.instanceId],
          DocumentName: 'AWS-RunShellScript',
          Comment: 'CertFlow substation install',
          TimeoutSeconds: 600,
          Parameters: { commands: [command] },
        }),
      );
    } catch (e: any) {
      throw new BadRequestException(`AWS refused to run the install: ${e?.message}. The role needs ssm:SendCommand for this instance and the AWS-RunShellScript document.`);
    }
    const commandId = sent.Command?.CommandId;
    if (!commandId) throw new BadRequestException('AWS did not return a command id.');
    this.logger.log(`SSM install sent to ${dto.instanceId} (${dto.region}), command ${commandId}, gateway ${enrolled.gatewayId}`);
    return { gatewayId: enrolled.gatewayId, commandId, instanceId: dto.instanceId };
  }

  async status(tenantId: string, dto: SsmStatusDto): Promise<SsmStatusResult> {
    const ssm = await this.ssmClient(dto.awsRoleArn, dto.region, tenantId);
    try {
      const r = await ssm.send(new GetCommandInvocationCommand({ CommandId: dto.commandId, InstanceId: dto.instanceId }));
      const status = r.Status || 'Pending';
      const done = ['Success', 'Failed', 'TimedOut', 'Cancelled', 'Cancelling'].includes(status);
      const out = [r.StandardOutputContent, r.StandardErrorContent].filter(Boolean).join('\n').trim();
      return { status, done, ok: status === 'Success', output: out.slice(-1800) };
    } catch (e: any) {
      if (e?.name === 'InvocationDoesNotExist') return { status: 'Pending', done: false, ok: false, output: '' }; // AWS needs a moment
      throw new BadRequestException(`Could not read the install result: ${e?.message}. The role needs ssm:GetCommandInvocation.`);
    }
  }
}
