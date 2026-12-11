import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

const KINDS = ['ENTRA_ID', 'GOOGLE', 'AWS_IAM_IDENTITY_CENTER', 'AD_FS', 'OKTA', 'OIDC', 'SAML'] as const;
const PRODUCT_ROLES = ['OWNER', 'APPROVER', 'MANAGER', 'CREATOR', 'VIEWER'] as const;

export class EnabledDto {
  @IsBoolean() enabled!: boolean;
}

export class SubstationProductsDto {
  @IsArray() @ArrayMaxSize(10) @IsIn(['CLM', 'MONITORING'], { each: true }) products!: ('CLM' | 'MONITORING')[];
}

export class CreateIdentityProviderDto {
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @IsString() @MinLength(1) @MaxLength(128) displayName!: string;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) domains!: string[];
  @IsObject() config!: Record<string, string>;
  @IsOptional() @IsString() @MaxLength(4096) clientSecret?: string;
  @IsOptional() @IsString() @MaxLength(512) groupsClaim?: string;
  @IsOptional() @IsString() defaultRole?: string;
}

export class UpdateIdentityProviderDto {
  @IsOptional() @IsString() @MaxLength(128) displayName?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) domains?: string[];
  @IsOptional() @IsObject() config?: Record<string, string>;
  @IsOptional() @IsString() @MaxLength(4096) clientSecret?: string;
  @IsOptional() @IsString() @MaxLength(512) groupsClaim?: string;
  @IsOptional() @IsString() defaultRole?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

export class GroupMappingDto {
  @IsString() @MinLength(1) @MaxLength(512) idpGroup!: string;
  @IsString() role!: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsIn(PRODUCT_ROLES) productRole?: (typeof PRODUCT_ROLES)[number];
}

export class SsoCallbackDto {
  @IsString() @MaxLength(4096) code!: string;
  @IsString() @MinLength(43) @MaxLength(128) codeVerifier!: string;
  @IsString() @MaxLength(2048) redirectUri!: string;
  @IsOptional() @IsIn(['tenant-portal', 'saas-controller']) client?: 'tenant-portal' | 'saas-controller';
}
