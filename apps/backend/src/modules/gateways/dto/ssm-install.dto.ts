import { IsString, IsNotEmpty, IsOptional, IsUUID, Matches, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const INSTANCE = /^i-[0-9a-f]{8,17}$/;
const ROLE_ARN = /^arn:aws:iam::\d{12}:role\/[\w+=,.@\/-]{1,512}$/;
const COMMAND_ID = /^[0-9a-f-]{36}$/;

export class SsmInstallDto {
  @ApiProperty({ example: 'prod-web-substation-01' })
  @IsString() @IsNotEmpty() @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'ap-southeast-1' })
  @Matches(REGION, { message: 'region must look like ap-southeast-1' })
  region!: string;

  @ApiProperty({ example: 'i-0038652b170feceaf' })
  @Matches(INSTANCE, { message: 'instanceId must look like i-0123456789abcdef0' })
  instanceId!: string;

  @ApiProperty({ example: 'arn:aws:iam::123456789012:role/CertFlow-SsmInstall' })
  @Matches(ROLE_ARN, { message: 'awsRoleArn must look like arn:aws:iam::123456789012:role/RoleName' })
  awsRoleArn!: string;

  @ApiPropertyOptional({ description: 'Main gateway the substation reports to (empty = shared)' })
  @IsOptional() @IsUUID()
  mainGatewayId?: string;
}

export class SsmStatusDto {
  @Matches(REGION) region!: string;
  @Matches(INSTANCE) instanceId!: string;
  @Matches(ROLE_ARN) awsRoleArn!: string;
  @Matches(COMMAND_ID, { message: 'commandId is not valid' }) commandId!: string;
}
