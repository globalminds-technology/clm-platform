import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Permission } from '@clm/shared-types';
import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { SecurityEventsService, toCef } from './security-events.service';
import { SecurityEventsQueryDto, SiemSettingsDto, UpdateAlertDto } from './security.dto';

const actorOf = (req: any) => req.user?.email || req.user?.id || 'unknown';

async function sendExport(res: Response, rows: any[], format: string | undefined) {
  if (format === 'cef') {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="certflow-security-events.cef"');
    res.send(rows.map(toCef).join('\n') + '\n');
  } else if (format === 'ndjson') {
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Content-Disposition', 'attachment; filename="certflow-security-events.ndjson"');
    res.send(rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  } else {
    res.json(rows);
  }
}

/** Tenant SOC view: security events, anomaly alerts, SIEM forwarding. */
@ApiTags('Security')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('security')
export class SecurityController {
  constructor(private readonly security: SecurityEventsService) {}

  @Get()
  @RequirePermission(Permission.AUDIT_READ, Permission.SECURITY_MANAGE)
  overview(@Req() req: any) {
    return this.security.overview(req.user.tenantId);
  }

  @Get('events')
  @RequirePermission(Permission.AUDIT_READ, Permission.SECURITY_MANAGE)
  async events(@Req() req: any, @Query() q: SecurityEventsQueryDto, @Res() res: Response) {
    await sendExport(res, await this.security.events(req.user.tenantId, q), q.format);
  }

  @Get('events/verify')
  @RequirePermission(Permission.AUDIT_READ, Permission.SECURITY_MANAGE)
  verify(@Req() req: any) {
    return this.security.verifyChain(req.user.tenantId);
  }

  @Patch('alerts/:id')
  @RequirePermission(Permission.SECURITY_MANAGE)
  updateAlert(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAlertDto) {
    return this.security.updateAlert(req.user.tenantId, id, dto.status, dto.note, actorOf(req));
  }

  @Put('siem')
  @RequirePermission(Permission.SECURITY_MANAGE)
  async siem(@Req() req: any, @Body() dto: SiemSettingsDto) {
    const r = await this.security.updateSiem(req.user.tenantId, dto);
    await this.security.record({
      tenantId: req.user.tenantId, category: 'ADMIN', eventType: 'SIEM_SETTINGS_CHANGED', severity: 'MEDIUM', actorId: req.user.id,
      actorEmail: req.user.email, sourceIp: req.ip, message: 'SIEM forwarding settings changed', details: { webhookUrl: dto.webhookUrl, minSeverity: dto.minSeverity, secretRotated: !!r.secret },
    });
    return r;
  }

  @Post('siem/test')
  @RequirePermission(Permission.SECURITY_MANAGE)
  test(@Req() req: any) {
    return this.security.testSiem(req.user.tenantId);
  }
}

/** Owner (platform) SOC view across all tenants. */
@ApiTags('Admin Security')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin/security')
@RequirePermission(Permission.PLATFORM_ADMIN)
export class OwnerSecurityController {
  constructor(private readonly security: SecurityEventsService) {}

  @Get()
  overview() {
    return this.security.overview(null);
  }

  @Get('events')
  async events(@Query() q: SecurityEventsQueryDto, @Res() res: Response) {
    await sendExport(res, await this.security.events(null, q), q.format);
  }

  @Patch('alerts/:id')
  updateAlert(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAlertDto) {
    return this.security.updateAlert(null, id, dto.status, dto.note, actorOf(req));
  }
}
