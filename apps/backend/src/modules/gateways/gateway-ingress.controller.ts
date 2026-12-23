import { SkipThrottle } from '@nestjs/throttler';
import { Controller, Post, Get, Header, Body, Param, HttpCode, HttpStatus, NotFoundException, ServiceUnavailableException, StreamableFile, UseGuards } from '@nestjs/common';
import { isSubstationAsset, loadSubstationAsset, substationReleaseConfigured } from './substation-release';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiHeader } from '@nestjs/swagger';
import * as fs from 'fs';
import * as path from 'path';
import { GatewaysService } from './gateways.service';
import { Public } from '../../shared/auth/public.decorator';
import { GatewayHeartbeatDto } from './dto/gateway-heartbeat.dto';
import { GatewayCommandAckDto } from './dto/gateway-command-ack.dto';
import { GatewayCredentialGuard } from './gateway-credential.guard';
import { LegacyIngressGuard } from './legacy-ingress.guard';
import { IsString, IsNotEmpty } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class IngressEnrollDto {
  @ApiProperty({ example: 'clm_enroll_YTAwM...', description: 'Single-use bootstrap enrollment token' })
  @IsString()
  @IsNotEmpty()
  token!: string;

  @ApiProperty({ example: 'gw-prod-01.acme.internal', description: 'Host machine FQDN / hostname' })
  @IsString()
  @IsNotEmpty()
  hostname!: string;

  @ApiProperty({ example: '10.0.1.15', description: 'Host primary internal IP' })
  @IsString()
  @IsNotEmpty()
  ipAddress!: string;

  @ApiProperty({ example: '1.0.0', description: 'Gateway daemon binary version' })
  @IsString()
  @IsNotEmpty()
  version!: string;
}

@ApiTags('Gateway Ingress')
@SkipThrottle() // substations behind one NAT address poll often; they authenticate per request
@Controller('ingress/gateway')
export class GatewayIngressController {
  constructor(private readonly gatewaysService: GatewaysService) {}

  @Public()
  @UseGuards(LegacyIngressGuard)
  @Post('enroll')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Satellite gateway enrollment handshake via bootstrap token' })
  @ApiResponse({ status: 200, description: 'Gateway activated. Response includes gatewaySecret, shown only once.' })
  async enroll(@Body() dto: IngressEnrollDto) {
    return this.gatewaysService.enrollWithToken(
      dto.token,
      dto.hostname,
      dto.ipAddress,
      dto.version,
    );
  }

  @Public()
  @UseGuards(LegacyIngressGuard, GatewayCredentialGuard)
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Gateway-Id', required: true })
  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Satellite gateway heartbeat beacon and pending command fetch' })
  @ApiResponse({ status: 200, description: 'Heartbeat acknowledged with pending commands' })
  async heartbeat(@Body() dto: GatewayHeartbeatDto) {
    return this.gatewaysService.processHeartbeat(dto);
  }

  @Public()
  @UseGuards(LegacyIngressGuard, GatewayCredentialGuard)
  @ApiBearerAuth()
  @ApiHeader({ name: 'X-Gateway-Id', required: true })
  @Post('command-ack')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Satellite gateway command completion acknowledgment' })
  @ApiResponse({ status: 200, description: 'Acknowledgment registered' })
  async commandAck(@Body() dto: GatewayCommandAckDto) {
    return this.gatewaysService.acknowledgeCommand(dto);
  }

  @Public()
  @Get('install.sh')
  @Header('Content-Type', 'text/x-shellscript')
  @ApiOperation({ summary: 'Download automated bootstrap installer script' })
  getInstallerScript(): string {
    const candidatePaths = [
      path.resolve(__dirname, '../../../../gateway/scripts/install.sh'),
      path.resolve(process.cwd(), 'apps/gateway/scripts/install.sh'),
      path.resolve(process.cwd(), 'gateway/scripts/install.sh'),
      path.resolve(__dirname, '../../../gateway/scripts/install.sh'),
    ];
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p, 'utf8');
      }
    }
    return `#!/usr/bin/env bash\necho "[ERROR] Installer script not found on host."\nexit 1;\n`;
  }

  @Public()
  @Get('install.ps1')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @ApiOperation({ summary: 'Windows installer for the substation (PowerShell)' })
  getWindowsInstaller(): string {
    for (const p of [
      path.resolve(__dirname, '../../../../gateway/scripts/install.ps1'),
      path.resolve(process.cwd(), 'apps/gateway/scripts/install.ps1'),
      path.resolve(process.cwd(), '../gateway/scripts/install.ps1'),
      path.resolve(__dirname, '../../../gateway/scripts/install.ps1'),
    ]) {
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    }
    return `throw "[ERROR] Installer script not found on the control plane."`;
  }

  @Public()
  @Get('download/:name')
  @Header('Content-Type', 'application/octet-stream')
  @ApiOperation({ summary: 'Substation program or its .sha256, served from the platform (the installer checks the hash)' })
  async downloadSubstation(@Param('name') name: string): Promise<StreamableFile> {
    if (!isSubstationAsset(name)) throw new NotFoundException('Unknown file');
    if (!substationReleaseConfigured()) throw new NotFoundException('Substation downloads are not configured on this control plane');
    let buf: Buffer | null;
    try {
      buf = await loadSubstationAsset(name);
    } catch {
      throw new ServiceUnavailableException('Could not fetch the substation release right now. Try again in a minute.');
    }
    if (!buf) throw new NotFoundException('File not found in the configured release');
    return new StreamableFile(buf);
  }

  @Public()
  @Get('hub-ca.pem')
  @Header('Content-Type', 'application/x-pem-file')
  @ApiOperation({ summary: 'CA certificate the substation uses to verify the hub (public data)' })
  getHubCa(): string {
    const pem = this.gatewaysService.hubCaPem();
    if (!pem) throw new NotFoundException('Hub CA is not configured on this control plane (HUB_CA_CERT_FILE)');
    return pem;
  }

  @Public()
  @Get('cloudformation.yaml')
  @Header('Content-Type', 'text/yaml')
  @Header('Content-Disposition', 'attachment; filename="clm-satellite-gateway.yaml"')
  @ApiOperation({ summary: 'Download CloudFormation YAML template pre-configured for VPC deployment' })
  getCloudFormationTemplate(): string {
    const candidatePaths = [
      path.resolve(__dirname, '../../../../infra/cloudformation/clm-satellite-gateway.yaml'),
      path.resolve(process.cwd(), 'infra/cloudformation/clm-satellite-gateway.yaml'),
      path.resolve(__dirname, '../../../infra/cloudformation/clm-satellite-gateway.yaml'),
    ];
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p, 'utf8');
      }
    }
    return `# CLM Satellite Gateway Template\nAWSTemplateFormatVersion: '2010-09-09'\n`;
  }

  @Public()
  @UseGuards(LegacyIngressGuard)
  @Get('runner.js')
  @Header('Content-Type', 'application/javascript')
  @ApiOperation({ summary: 'Download standalone satellite gateway runner script' })
  getRunnerScript(): string {
    const candidatePaths = [
      path.resolve(__dirname, '../../../../gateway/runner.js'),
      path.resolve(process.cwd(), 'apps/gateway/runner.js'),
      path.resolve(process.cwd(), 'gateway/runner.js'),
      path.resolve(__dirname, '../../../gateway/runner.js'),
    ];
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p, 'utf8');
      }
    }
    return `console.error('[ERROR] Runner script not found on host.');\nprocess.exit(1);\n`;
  }
}

