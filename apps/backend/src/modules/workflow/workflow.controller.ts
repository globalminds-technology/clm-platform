import { RequireProduct } from '../../shared/auth/product.decorator';
import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, Role } from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { ProductsService } from './products.service';
import { CertificateRequestsService } from './requests.service';
import { PlacementsService } from './placements.service';
import { ChecklistService } from './checklist.service';
import {
  AssignDomainEntryDto, AssignRequestProductDto, BulkDecisionDto, ChecklistDto, DecisionDto, ImportCertificateDto, SubmitCertificateRequestDto, UpdateProductDto, UpsertProductDto,
} from './dto/workflow.dto';

const READERS = [Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY];

@ApiTags('Products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller()
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get('products') @Roles(...READERS)
  list(@CurrentTenant() t: string) { return this.products.list(t); }

  @Get('products/:id') @Roles(...READERS)
  get(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string) { return this.products.get(t, id); }

  @Post('products') @RequirePermission(Permission.PRODUCT_MANAGE)
  create(@CurrentTenant() t: string, @Body() dto: UpsertProductDto, @CurrentUser() u: any) { return this.products.create(t, dto, u); }

  @Patch('products/:id') @RequirePermission(Permission.PRODUCT_MANAGE)
  update(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto, @CurrentUser() u: any) {
    return this.products.update(t, id, dto, u);
  }

  @Delete('products/:id') @RequirePermission(Permission.PRODUCT_MANAGE)
  remove(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: any) { return this.products.remove(t, id, u); }

  @Get('domain-entries') @Roles(...READERS)
  domains(@CurrentTenant() t: string, @Query('status') status?: string) { return this.products.listDomainEntries(t, status); }

  @Post('domain-entries/:id/assign') @RequirePermission(Permission.PRODUCT_MANAGE) @HttpCode(HttpStatus.OK)
  async assign(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDomainEntryDto, @CurrentUser() u: any) {
    await this.products.assignDomainEntry(t, id, dto.productId, u);
    return { success: true };
  }
}

@ApiTags('Certificate Requests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller('certificate-requests')
export class CertificateRequestsController {
  constructor(
    private readonly requests: CertificateRequestsService,
    private readonly placements: PlacementsService,
    private readonly checklists: ChecklistService,
  ) {}

  @Get() @Roles(...READERS)
  @ApiOperation({ summary: 'List requests; inbox=true returns only what the caller can decide or assign' })
  list(@CurrentTenant() t: string, @CurrentUser() u: any, @Query('status') status?: string, @Query('inbox') inbox?: string, @Query('awaitingApply') awaitingApply?: string) {
    return this.requests.list(t, u, { status, inbox: inbox === 'true', awaitingApply: awaitingApply === 'true' });
  }

  @Get('checklist/:certificateId') @Roles(...READERS)
  @ApiOperation({ summary: 'What an existing certificate still needs before it can renew' })
  certificateChecklist(@CurrentTenant() t: string, @Param('certificateId', ParseUUIDPipe) id: string) { return this.checklists.forCertificate(t, id); }

  @Get('issuers') @Roles(...READERS)
  @ApiOperation({ summary: 'CAs for the request form, with the targets each can serve' })
  issuers(@CurrentTenant() t: string) { return this.checklists.issuers(t); }

  @Post('checklist') @RequirePermission(Permission.CERTIFICATE_REQUEST, Permission.CERTIFICATE_IMPORT) @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'What a request being filled in still needs; changes nothing' })
  requestChecklist(@CurrentTenant() t: string, @Body() dto: ChecklistDto) { return this.checklists.forRequest(t, dto); }

  @Get(':id') @Roles(...READERS)
  get(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: any) { return this.requests.detail(t, id, u); }

  @Post() @RequirePermission(Permission.CERTIFICATE_REQUEST)
  submit(@CurrentTenant() t: string, @Body() dto: SubmitCertificateRequestDto, @CurrentUser() u: any) { return this.requests.submit(t, dto, u); }

  @Post('import') @RequirePermission(Permission.CERTIFICATE_IMPORT)
  @ApiOperation({ summary: 'Import a certificate + key; the key is encrypted for each target substation and never stored in clear' })
  import(@CurrentTenant() t: string, @Body() dto: ImportCertificateDto, @CurrentUser() u: any) { return this.requests.importCertificate(t, dto, u); }

  @Post('renewals/:certificateId') @RequirePermission(Permission.CERTIFICATE_REQUEST) @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Renew a placed certificate now (new key on every substation; auto-approved when the product allows)' })
  async renew(@CurrentTenant() t: string, @Param('certificateId', ParseUUIDPipe) certificateId: string, @CurrentUser() u: any) {
    const r = await this.requests.createRenewalRequest(t, certificateId, `requested by ${u?.email || u?.id}`);
    return this.requests.detail(t, r.id, u);
  }

  @Post('bulk-approve') @RequirePermission(Permission.CERTIFICATE_APPROVE) @HttpCode(HttpStatus.OK)
  bulkApprove(@CurrentTenant() t: string, @Body() dto: BulkDecisionDto, @CurrentUser() u: any) {
    return this.requests.bulkApprove(t, dto.ids, u, dto.comment);
  }

  @Post(':id/approve') @RequirePermission(Permission.CERTIFICATE_APPROVE) @HttpCode(HttpStatus.OK)
  approve(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto, @CurrentUser() u: any) {
    return this.requests.approve(t, id, u, dto.comment);
  }

  @Post(':id/reject') @RequirePermission(Permission.CERTIFICATE_APPROVE) @HttpCode(HttpStatus.OK)
  reject(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto, @CurrentUser() u: any) {
    return this.requests.reject(t, id, u, dto.comment);
  }

  @Post(':id/cancel') @RequirePermission(Permission.CERTIFICATE_REQUEST) @HttpCode(HttpStatus.OK)
  cancel(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: any) { return this.requests.cancel(t, id, u); }

  @Post(':id/assign-product') @RequirePermission(Permission.PRODUCT_MANAGE) @HttpCode(HttpStatus.OK)
  assign(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignRequestProductDto, @CurrentUser() u: any) {
    return this.requests.assignProduct(t, id, dto.productId, u);
  }

  @Post(':id/placements/:placementId/apply') @RequirePermission(Permission.CERTIFICATE_DEPLOY) @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Apply (install) an issued placement now' })
  async apply(
    @CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @Param('placementId', ParseUUIDPipe) placementId: string, @CurrentUser() u: any,
  ) {
    await this.placements.apply(t, placementId, u);
    return this.requests.detail(t, id, u);
  }
}
