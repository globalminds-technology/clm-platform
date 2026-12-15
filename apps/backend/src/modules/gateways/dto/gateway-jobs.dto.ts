import { ArrayMaxSize, IsArray, IsEnum, IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { GatewayEnvironment, GatewayLocationType } from '@clm/shared-types';

export class CreateDiscoveryJobDto {
  @ApiPropertyOptional({ example: ['10.0.1.15:443', 'shop.internal'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4096)
  @IsString({ each: true })
  targets?: string[];

  @ApiPropertyOptional({ example: ['/etc/nginx/ssl'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  paths?: string[];

  @ApiPropertyOptional({ description: 'Run at or after this time (default: next poll)' })
  @IsOptional()
  @IsISO8601()
  notBefore?: string;
}

export class UpdateGatewayPlacementDto {
  @ApiPropertyOptional({ enum: GatewayEnvironment })
  @IsOptional()
  @IsEnum(GatewayEnvironment)
  environment?: GatewayEnvironment;

  @ApiPropertyOptional({ enum: GatewayLocationType })
  @IsOptional()
  @IsEnum(GatewayLocationType)
  locationType?: GatewayLocationType;

  @ApiPropertyOptional({ example: 'ap-south-1' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  region?: string | null;

  @ApiPropertyOptional({ example: 'NTT DC1' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  siteLabel?: string | null;

  @ApiPropertyOptional({ minimum: 60, maximum: 900 })
  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(900)
  pollIntervalSec?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 90 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  prefetchWindowDays?: number;
}
