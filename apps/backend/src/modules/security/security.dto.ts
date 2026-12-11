import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

const SEV = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export class SecurityEventsQueryDto {
  @IsOptional() @IsIn(['AUTH', 'ACCESS', 'KEY', 'SUBSTATION', 'CERTIFICATE', 'ADMIN', 'ANOMALY']) category?: string;
  @IsOptional() @IsIn(SEV) severity?: string;
  @IsOptional() @IsString() @MaxLength(60) type?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) limit?: number;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @IsIn(['json', 'ndjson', 'cef']) format?: string;
}

export class UpdateAlertDto {
  @IsIn(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']) status!: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class SiemSettingsDto {
  @IsOptional() @IsString() @MaxLength(2048) webhookUrl?: string;
  @IsOptional() @IsIn(SEV) minSeverity?: 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  @IsOptional() @IsBoolean() rotateSecret?: boolean;
}
