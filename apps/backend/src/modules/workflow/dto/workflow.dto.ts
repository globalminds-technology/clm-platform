import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

/** Any 8-4-4-4-12 hex id (seeded ids are not RFC 4122 v1-5). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ProductMemberDto {
  @Matches(UUID, { message: '$property must be a UUID' }) userId!: string;
  @IsIn(['OWNER', 'APPROVER']) role!: 'OWNER' | 'APPROVER';
}

export class UpsertProductDto {
  @IsString() @MaxLength(128) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsInt() @Min(0) budgetCents?: number | null;
  @IsOptional() @IsIn(['MONTH', 'QUARTER', 'YEAR']) budgetPeriod?: 'MONTH' | 'QUARTER' | 'YEAR';
  @IsOptional() @IsInt() @Min(1) @Max(5) approvalsRequired?: number;
  @IsOptional() @IsBoolean() autoApproveRenewals?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ProductMemberDto) members?: ProductMemberDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) domains?: string[];
}

export class UpdateProductDto {
  @IsOptional() @IsString() @MaxLength(128) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsInt() @Min(0) budgetCents?: number | null;
  @IsOptional() @IsIn(['MONTH', 'QUARTER', 'YEAR']) budgetPeriod?: 'MONTH' | 'QUARTER' | 'YEAR';
  @IsOptional() @IsInt() @Min(1) @Max(5) approvalsRequired?: number;
  @IsOptional() @IsBoolean() autoApproveRenewals?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ProductMemberDto) members?: ProductMemberDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) domains?: string[];
}

export class AssignDomainEntryDto {
  @Matches(UUID, { message: '$property must be a UUID' }) productId!: string;
}

export class PlacementDto {
  @IsString() @MaxLength(32) label!: string;
  @Matches(UUID, { message: '$property must be a UUID' }) gatewayId!: string;
  @IsOptional() @IsIn(['FILE', 'NGINX', 'APACHE', 'POSTGRESQL', 'MONGODB']) profile?: string;
  @IsOptional() @IsString() @MaxLength(512) certPath?: string;
  @IsOptional() @IsString() @MaxLength(512) keyPath?: string;
  @IsOptional() @IsString() @MaxLength(512) chainPath?: string;
  @IsOptional() @IsString() @MaxLength(512) bundlePath?: string;
  @IsOptional() @IsString() @MaxLength(255) verifyHost?: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) verifyPort?: number;
}

class ApplyFields {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PlacementDto) placements!: PlacementDto[];
  @IsIn(['AUTO', 'MANUAL', 'SCHEDULED']) applyMode!: 'AUTO' | 'MANUAL' | 'SCHEDULED';
  @IsOptional() @IsISO8601() applyAt?: string;
  @IsOptional() @IsString() @MaxLength(2000) justification?: string;
  @IsOptional() @Matches(UUID, { message: '$property must be a UUID' }) productId?: string;
}

export class SubmitCertificateRequestDto extends ApplyFields {
  @IsIn(['SINGLE', 'WILDCARD', 'SAN', 'INTERNAL']) certType!: 'SINGLE' | 'WILDCARD' | 'SAN' | 'INTERNAL';
  @IsString() @MaxLength(255) commonName!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) sans?: string[];
  @IsOptional() @IsIn(['ECDSA_P256', 'ECDSA_P384', 'RSA_2048', 'RSA_4096']) keyAlgorithm?: 'ECDSA_P256' | 'ECDSA_P384' | 'RSA_2048' | 'RSA_4096';
  @IsString() @MaxLength(64) issuer!: string;
}

export class ImportCertificateDto extends ApplyFields {
  @IsString() @MaxLength(20000) certificatePem!: string;
  @IsOptional() @IsString() @MaxLength(60000) chainPem?: string;
  @IsString() @MaxLength(20000) privateKeyPem!: string;
}

export class DecisionDto {
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class AssignRequestProductDto {
  @Matches(UUID, { message: '$property must be a UUID' }) productId!: string;
}
