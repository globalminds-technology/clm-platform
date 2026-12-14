import { IsString, IsNotEmpty, IsArray, IsOptional, IsEnum, MaxLength, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DeployTargetType, GatewayEnvironment, GatewayLocationType, type EnrollGatewayRequest } from '@clm/shared-types';

export class EnrollGatewayDto implements EnrollGatewayRequest {
  @ApiProperty({ description: 'Human-readable name for the gateway daemon', example: 'us-east-1-k8s-cluster' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiPropertyOptional({
    description: 'Labels for gateway fleet targeting and placement',
    example: { env: 'production', region: 'us-east-1' },
  })
  @IsOptional()
  labels?: Record<string, string>;

  @ApiPropertyOptional({
    description: 'Supported deployment targets on this gateway host',
    enum: DeployTargetType,
    isArray: true,
  })
  @IsArray()
  @IsEnum(DeployTargetType, { each: true })
  @IsOptional()
  targetTypesSupported?: DeployTargetType[];

  @ApiPropertyOptional({ enum: GatewayEnvironment, default: GatewayEnvironment.PROD })
  @IsOptional()
  @IsEnum(GatewayEnvironment)
  environment?: GatewayEnvironment;

  @ApiPropertyOptional({ enum: GatewayLocationType, default: GatewayLocationType.ON_PREM })
  @IsOptional()
  @IsEnum(GatewayLocationType)
  locationType?: GatewayLocationType;

  @ApiPropertyOptional({ example: 'ap-south-1' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  region?: string;

  @ApiPropertyOptional({ example: 'NTT DC1' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  siteLabel?: string;

  @ApiPropertyOptional({ description: 'Main gateway that will serve this substation; omit for the shared one' })
  @IsOptional()
  @IsUUID()
  mainGatewayId?: string;
}
