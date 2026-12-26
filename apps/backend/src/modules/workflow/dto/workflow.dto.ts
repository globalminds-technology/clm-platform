import { Type } from 'class-transformer';
import { INSTALL_PROFILES } from '@clm/shared-types';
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
  @IsOptional() @IsIn([...INSTALL_PROFILES]) profile?: string;
  @IsOptional() @IsString() @MaxLength(512) certPath?: string;
  @IsOptional() @IsString() @MaxLength(512) keyPath?: string;
  @IsOptional() @IsString() @MaxLength(512) chainPath?: string;
  @IsOptional() @IsString() @MaxLength(512) bundlePath?: string;
  @IsOptional() @IsString() @MaxLength(255) verifyHost?: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) verifyPort?: number;
  // Windows / Tomcat / Kubernetes targets (the substation validates them again)
  @IsOptional() @IsIn(['My', 'WebHosting']) storeName?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9 ._()-]{1,128}$/) site?: string;
  @IsOptional() @Matches(/^(\*\.)?[A-Za-z0-9.-]{1,253}$/) hostHeader?: string;
  @IsOptional() @Matches(/^(\*|[0-9a-fA-F.:]{2,45})$/) bindingIp?: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) bindingPort?: number;
  @IsOptional() @Matches(/^[A-Za-z][A-Za-z0-9_$]{0,15}$/) sqlInstance?: string;
  @IsOptional() @IsString() @MaxLength(512) keystorePath?: string;
  @IsOptional() @Matches(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/) @MaxLength(63) namespace?: string;
  @IsOptional() @Matches(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/) @MaxLength(253) secretName?: string;
}

class ApplyFields {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PlacementDto) placements!: PlacementDto[];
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
  @IsOptional() @IsString() @MaxLength(20000) csrPem?: string;
}

export class ImportCertificateDto extends ApplyFields {
  @IsString() @MaxLength(20000) certificatePem!: string;
  @IsOptional() @IsString() @MaxLength(60000) chainPem?: string;
  @IsOptional() @IsString() @MaxLength(20000) privateKeyPem?: string;
}

class ChecklistPlacementDto {
  @IsString() @MaxLength(32) label!: string;
  @IsOptional() @Matches(UUID, { message: '$property must be a UUID' }) gatewayId?: string;
  @IsOptional() @IsIn([...INSTALL_PROFILES]) profile?: string;
}

/** A half-filled request form is fine here: what is missing is the answer. */
export class ChecklistDto {
  @IsIn(['NEW', 'IMPORT']) mode!: 'NEW' | 'IMPORT';
  @IsArray() @ArrayMaxSize(101) @IsString({ each: true }) @MaxLength(255, { each: true }) names!: string[];
  @IsOptional() @IsString() @MaxLength(64) issuer?: string;
  @IsOptional() @IsIn(['SUBSTATION', 'CLOUD', 'NONE']) target?: 'SUBSTATION' | 'CLOUD' | 'NONE';
  @IsOptional() @IsBoolean() hasCsr?: boolean;
  @IsIn(['AUTO', 'MANUAL', 'SCHEDULED']) applyMode!: 'AUTO' | 'MANUAL' | 'SCHEDULED';
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ChecklistPlacementDto) placements!: ChecklistPlacementDto[];
}

export class DecisionDto {
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class BulkDecisionDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @Matches(UUID, { each: true, message: 'each id must be a UUID' }) ids!: string[];
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class AssignRequestProductDto {
  @Matches(UUID, { message: '$property must be a UUID' }) productId!: string;
}
