import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';

export class CompleteOnboardingDto {
  @IsString() @MinLength(20) @MaxLength(128) token!: string;
  @IsString() @MinLength(2) @MaxLength(128) organizationName!: string;
  @IsEmail() adminEmail!: string;
  @IsString() @MinLength(1) @MaxLength(64) adminFirstName!: string;
  @IsOptional() @IsString() @MaxLength(64) adminLastName?: string;
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
}

export class ChangeRequestDto {
  @IsIn(['UPGRADE', 'DOWNGRADE', 'RENEWAL', 'TERM_CHANGE', 'CANCEL']) kind!: 'UPGRADE' | 'DOWNGRADE' | 'RENEWAL' | 'TERM_CHANGE' | 'CANCEL';
  @IsOptional() @IsString() @MaxLength(64) requestedTier?: string;
  @IsOptional() @IsIn(['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'MULTI_YEAR']) term?: string;
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
}

export class UpdateChangeRequestDto {
  @IsIn(['OPEN', 'OFFER_SENT', 'DONE', 'DECLINED']) status!: string;
  @IsOptional() @IsString() @MaxLength(2000) ownerNote?: string;
}

export class DimensionDto {
  @Matches(/^[A-Za-z0-9_.-]{1,64}$/) dimension!: string;
  @IsString() @MinLength(1) @MaxLength(128) name!: string;
  @IsIn(['CONTRACT', 'METERED']) kind!: 'CONTRACT' | 'METERED';
  @IsOptional() @IsString() tier?: string | null;
  @IsOptional() @IsInt() @Min(0) maxCertificates?: number | null;
  @IsOptional() @IsInt() @Min(0) maxGateways?: number | null;
  @IsOptional() @IsIn(['CERTIFICATES', 'SUBSTATIONS', 'PAID_CA_ORDERS']) metric?: 'CERTIFICATES' | 'SUBSTATIONS' | 'PAID_CA_ORDERS' | null;
  @IsOptional() @IsInt() @Min(0) includedUnits?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
}
