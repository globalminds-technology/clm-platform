import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { PRODUCT_SCOPED_ROLES } from '@clm/shared-types';
import { RequireProduct } from '../../shared/auth/product.decorator';
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { NotFoundException as CertNotFound } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Role, type Certificate, type CertificateFilterParams, type LiveTlsProbeResult, type ZeroTrustAuditResponse } from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { CertificatesService } from './certificates.service';
import { CreateCertificateDto } from './dto/create-certificate.dto';

@ApiTags('Certificates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller('certificates')
export class CertificatesController {
  constructor(
    private readonly certificatesService: CertificatesService,
    private readonly tenantContext: TenantContextService,
  ) { }

  /** Cert Creators / Approvers see only certificates of products they belong to; null = no restriction. */
  private async visibleIds(tenantId: string, user: any): Promise<Set<string> | null> {
    if (!(PRODUCT_SCOPED_ROLES as string[]).includes(String(user?.role))) return null;
    const rows = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT c.id FROM certificates c JOIN product_members pm ON pm.product_id = c.product_id WHERE pm.user_id = $1`, [user.id])).rows,
    );
    return new Set(rows.map(r => r.id as string));
  }

  @Post('probe')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Probe live domain over TLS to extract actual X.509 certificate and remaining validity' })
  @ApiResponse({ status: 200, description: 'Live TLS probe completed successfully' })
  async probe(
    @Body() body: { domain: string; port?: number },
  ): Promise<LiveTlsProbeResult> {
    return this.certificatesService.probeLive(body.domain, body.port || 443);
  }

  @Get('ct-logs')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'Poll public RFC 6962 Certificate Transparency logs for a domain' })
  @ApiResponse({ status: 200, description: 'Public CT logs retrieved' })
  async getCtLogs(@Query('domain') domain: string) {
    return this.certificatesService.getCtLogs(domain);
  }

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'List all certificates under RLS tenant isolation' })
  @ApiResponse({ status: 200, description: 'Certificates retrieved successfully' })
  async findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters?: CertificateFilterParams,
    @CurrentUser() user?: any,
  ): Promise<Certificate[]> {
    const all = await this.certificatesService.findAll(tenantId, filters);
    const visible = await this.visibleIds(tenantId, user);
    return visible ? all.filter(c => visible.has(c.id)) : all;
  }

  @Get(':id')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'Get certificate details by ID' })
  @ApiResponse({ status: 200, description: 'Certificate retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Certificate not found' })
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user?: any,
  ): Promise<Certificate> {
    const visible = await this.visibleIds(tenantId, user);
    if (visible && !visible.has(id)) throw new CertNotFound('Certificate not found');
    return this.certificatesService.findById(tenantId, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Create and track a new SSL/TLS certificate' })
  @ApiResponse({ status: 201, description: 'Certificate registered' })
  async create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateCertificateDto,
    @CurrentUser() user: any,
  ): Promise<Certificate> {
    return this.certificatesService.create(tenantId, createDto, user);
  }

  @Get(':id/renewal-context')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Get pre-populated renewal context (tenant org data + connected cloud providers) for renewal modal' })
  @ApiResponse({ status: 200, description: 'Renewal context retrieved successfully' })
  async getRenewalContext(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.certificatesService.getRenewalContext(tenantId, id);
  }

  @Post(':id/generate-csr')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Generate fresh PKCS#10 CSR and key pair with tenant metadata for CA submission' })
  @ApiResponse({ status: 200, description: 'CSR generated successfully' })
  async generateCsr(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body?: {
      keyAlgorithm?: 'RSA_2048' | 'RSA_4096';
      organization?: string;
      department?: string;
      country?: string;
    },
  ) {
    return this.certificatesService.generateRenewalCsr(tenantId, id, body);
  }

  @Post(':id/renew')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Trigger renewal workflow for a managed certificate with CA and DNS validation' })
  @ApiResponse({ status: 200, description: 'Renewal triggered' })
  async renew(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() renewRequest?: any,
    @CurrentUser() user?: any,
  ): Promise<Certificate> {
    return this.certificatesService.renew(tenantId, id, renewRequest, user);
  }

  @Post(':id/reprobe')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Re-probe external live host to synchronize real TLS certificate data' })
  @ApiResponse({ status: 200, description: 'Live probe completed and database updated' })
  async reprobe(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.certificatesService.reprobe(tenantId, id);
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD)
  @ApiOperation({ summary: 'Revoke a certificate with RFC 5280 compliance reason code' })
  @ApiResponse({ status: 200, description: 'Certificate revoked and ledger updated' })
  async revoke(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body?: any,
    @CurrentUser() user?: any,
  ): Promise<Certificate> {
    return this.certificatesService.revoke(tenantId, id, body, user);
  }

  @Post(':id/deploy')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Manually dispatch certificate deployment to assigned Satellite Gateway' })
  @ApiResponse({ status: 200, description: 'Deployment command dispatched' })
  async deploy(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body('gatewayId') gatewayId?: string,
    @Body('targetType') targetType?: string,
    @CurrentUser() user?: any,
    @Body('installPaths') installPaths?: Record<string, string>,
    @Body('notBefore') notBefore?: string,
    @Body('verifyHost') verifyHost?: string,
    @Body('verifyPort') verifyPort?: number,
  ) {
    return this.certificatesService.deploy(tenantId, id, gatewayId, targetType, user, { installPaths, notBefore, verifyHost, verifyPort });
  }

  @Patch(':id/binding')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD)
  @ApiOperation({ summary: 'Update Sticky CA integration binding, auto-renew threshold, and Gateway' })
  @ApiResponse({ status: 200, description: 'Certificate binding updated' })
  async updateBinding(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body: { caIntegrationId?: string | null; gatewayId?: string | null; autoRenew?: boolean; renewBeforeDays?: number },
    @CurrentUser() user?: any,
  ): Promise<Certificate> {
    return this.certificatesService.updateBinding(tenantId, id, body, user);
  }

  @Get(':id/manual-dns-challenge')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Get the DNS TXT challenge record required for manual domain validation' })
  async getManualDnsChallenge(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.certificatesService.getManualDnsChallenge(tenantId, id);
  }

  @Post(':id/verify-manual-dns')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Verify live DNS TXT record for a pending manual validation certificate' })
  async verifyManualDns(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user?: any,
  ) {
    return this.certificatesService.verifyManualDns(tenantId, id, user);
  }

  @Get('zero-trust-audit')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR)
  @ApiOperation({ summary: 'Audit Zero-Trust compliance verifying 0 private keys reside in SaaS Control Plane' })
  @ApiResponse({ status: 200, description: 'Zero-Trust compliance audit certificate' })
  async getZeroTrustAudit(@CurrentTenant() tenantId: string): Promise<ZeroTrustAuditResponse> {
    return this.certificatesService.getZeroTrustAudit(tenantId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN)
  @ApiOperation({ summary: 'Revoke and delete a certificate' })
  @ApiResponse({ status: 204, description: 'Certificate deleted' })
  async delete(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user?: any,
  ): Promise<void> {
    return this.certificatesService.delete(tenantId, id, user);
  }
}
