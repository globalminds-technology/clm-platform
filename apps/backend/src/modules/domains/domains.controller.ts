import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Role } from '@clm/shared-types';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { DomainsService } from './domains.service';

@ApiTags('Domains')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('domains')
export class DomainsController {
  constructor(private readonly domainsService: DomainsService) {}

  @Get('inspect')
  @Roles(
    Role.SUPER_ADMIN,
    Role.TENANT_ADMIN,
    Role.SECURITY_LEAD,
    Role.DEVOPS_ENGINEER,
    Role.AUDITOR,
    Role.READ_ONLY,
  )
  @ApiOperation({ summary: 'Inspect live TLS certificate and RDAP/WHOIS data for an external domain' })
  @ApiQuery({ name: 'domain', required: true, type: String })
  inspectDomain(@Query('domain') domain: string) {
    return this.domainsService.inspectDomain(domain);
  }

  @Get('verified')
  @Roles(
    Role.SUPER_ADMIN,
    Role.TENANT_ADMIN,
    Role.SECURITY_LEAD,
    Role.DEVOPS_ENGINEER,
    Role.AUDITOR,
    Role.READ_ONLY,
  )
  @ApiOperation({ summary: 'List verified external domains for this tenant' })
  listVerified(@CurrentTenant() tenantId: string) {
    return this.domainsService.listVerifiedDomains(tenantId);
  }

  @Post('verify/start')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Generate DNS TXT or HTTP-01 ownership proof challenge for an external domain' })
  startVerification(
    @CurrentTenant() tenantId: string,
    @Body() body: { domain: string; method?: 'DNS_TXT' | 'HTTP_01' },
  ) {
    return this.domainsService.startVerification(tenantId, body.domain, body.method || 'DNS_TXT');
  }

  @Post('verify/check')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Verify DNS TXT or HTTP-01 ownership proof and onboard certificate to monitoring' })
  checkVerification(
    @CurrentTenant() tenantId: string,
    @Body() body: { domain: string },
  ) {
    return this.domainsService.checkVerification(tenantId, body.domain);
  }
}
