import { RequireProduct } from '../../shared/auth/product.decorator';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@clm/shared-types';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { DnsService } from './dns/dns.service';
import { DNS_PROVIDER_FIELDS, type DnsProviderType } from './dns/dns-drivers';
import { IssuerOrdersService } from './issuer-orders.service';
import { CloudInventoryService } from './cloud/cloud-inventory.service';

const READERS = [Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY];
const OPERATORS = [Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER];
const ADMINS = [Role.SUPER_ADMIN, Role.TENANT_ADMIN];
const UUID = ParseUUIDPipe;

export class CreateDnsProviderDto {
  @ApiProperty({ enum: Object.keys(DNS_PROVIDER_FIELDS) }) @IsIn(Object.keys(DNS_PROVIDER_FIELDS)) provider!: DnsProviderType;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(128) name!: string;
  @ApiPropertyOptional({ description: 'Zones served; discovered automatically when empty' }) @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) zones?: string[];
  @ApiProperty({ description: 'Provider credentials (see DNS_PROVIDER_FIELDS)' }) @IsObject() credentials!: Record<string, unknown>;
}

@ApiTags('Issuance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller()
export class IssuanceController {
  constructor(
    private readonly dns: DnsService,
    private readonly orders: IssuerOrdersService,
    private readonly inventory: CloudInventoryService,
  ) {}

  // DNS automation
  @Get('dns-providers') @Roles(...READERS)
  listProviders(@CurrentTenant() t: string) {
    return this.dns.listProviders(t);
  }

  @Get('dns-providers/fields') @Roles(...READERS)
  providerFields() {
    return DNS_PROVIDER_FIELDS;
  }

  @Post('dns-providers') @Roles(...ADMINS)
  createProvider(@CurrentTenant() t: string, @Body() dto: CreateDnsProviderDto, @CurrentUser() u: any) {
    return this.dns.createProvider(t, dto, { id: u?.sub || u?.id, email: u?.email });
  }

  @Post('dns-providers/:id/test') @Roles(...ADMINS)
  testProvider(@CurrentTenant() t: string, @Param('id', UUID) id: string) {
    return this.dns.testProvider(t, id);
  }

  @Delete('dns-providers/:id') @HttpCode(200) @Roles(...ADMINS)
  deleteProvider(@CurrentTenant() t: string, @Param('id', UUID) id: string) {
    return this.dns.deleteProvider(t, id);
  }

  @Get('dns-records') @Roles(...READERS)
  listRecords(@CurrentTenant() t: string, @Query('referenceId') referenceId?: string) {
    return this.dns.listRecords(t, referenceId || undefined);
  }

  @Post('dns-records/:id/verify') @Roles(...OPERATORS)
  async verifyRecord(@CurrentTenant() t: string, @Param('id', UUID) id: string) {
    return { verified: await this.dns.verify(t, id) };
  }

  // Issuer orders & wallet
  @Get('issuer-orders') @Roles(...READERS)
  listOrders(@CurrentTenant() t: string, @Query('certificateId') certificateId?: string) {
    return this.orders.listOrders(t, certificateId && /^[0-9a-f-]{36}$/i.test(certificateId) ? certificateId : undefined);
  }

  @Get('ca-integrations/:id/balance') @Roles(...OPERATORS)
  balance(@CurrentTenant() t: string, @Param('id', UUID) id: string) {
    return this.orders.balance(t, id);
  }

  // Cloud inventory
  @Get('certificate-locations') @Roles(...READERS)
  locations(@CurrentTenant() t: string, @Query('certificateId') certificateId?: string) {
    return this.inventory.locations(t, certificateId && /^[0-9a-f-]{36}$/i.test(certificateId) ? certificateId : undefined);
  }

  @Post('cloud-accounts/:id/inventory') @Roles(...OPERATORS)
  syncInventory(@CurrentTenant() t: string, @Param('id', UUID) id: string, @CurrentUser() u: any) {
    return this.inventory.syncAccount(t, id, u?.email || 'user');
  }
}
