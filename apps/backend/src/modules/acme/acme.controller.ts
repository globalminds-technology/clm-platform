import { RequireProduct } from '../../shared/auth/product.decorator';
import { All, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Role } from '@clm/shared-types';
import { Public } from '../../shared/auth/public.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { AcmeProblem } from './acme-jws';
import { AcmeService, type AcmeReply } from './acme.service';
import { CreateEabKeyDto } from './dto/acme.dto';

/** Absolute base URL of the ACME API as the client sees it. */
function acmeBase(req: Request) {
  if (process.env.ACME_BASE_URL) return process.env.ACME_BASE_URL.replace(/\/$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0]!.trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host).split(',')[0]!.trim();
  return `${proto}://${host}/api/v1/acme`;
}

/** RFC 8555 endpoints (unauthenticated; every POST is a JWS signed by the account key). */
@ApiExcludeController()
@Public()
@Controller('acme')
export class AcmeController {
  constructor(private readonly acme: AcmeService) {}

  private async send(req: Request, res: Response, fn: (base: string) => Promise<AcmeReply>) {
    const base = acmeBase(req);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Link', `<${base}/directory>;rel="index"`);
    try {
      const r = await fn(base);
      res.setHeader('Replay-Nonce', await this.acme.newNonce());
      for (const [k, v] of Object.entries(r.headers || {})) res.setHeader(k, v);
      res.status(r.status);
      if (r.text !== undefined) res.type(r.contentType || 'text/plain').send(r.text);
      else if (r.body !== undefined) res.type('application/json').send(JSON.stringify(r.body));
      else res.end();
    } catch (e: any) {
      const p = e instanceof AcmeProblem ? e : new AcmeProblem('serverInternal', 'Internal error', 500);
      if (!(e instanceof AcmeProblem)) console.error('ACME error', e);
      res.setHeader('Replay-Nonce', await this.acme.newNonce().catch(() => ''));
      res.status(p.status).type('application/problem+json').send(JSON.stringify(p.toJSON()));
    }
  }

  @Get('directory')
  directory(@Req() req: Request, @Res() res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    res.type('application/json').send(JSON.stringify(this.acme.directory(acmeBase(req))));
  }

  @All('new-nonce')
  async newNonce(@Req() req: Request, @Res() res: Response) {
    res.setHeader('Replay-Nonce', await this.acme.newNonce());
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Link', `<${acmeBase(req)}/directory>;rel="index"`);
    res.status(req.method === 'GET' ? 204 : 200).end();
  }

  @Post('new-account')
  newAccount(@Req() req: Request, @Res() res: Response) {
    return this.send(req, res, base => this.acme.newAccount(req.body, base));
  }

  @Post('acct/:id')
  account(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    return this.send(req, res, base => this.acme.account(req.body, base, id));
  }

  @Post('acct/:id/orders')
  accountOrders(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    return this.send(req, res, base => this.acme.accountOrders(req.body, base, id));
  }

  @Post('new-order')
  newOrder(@Req() req: Request, @Res() res: Response) {
    return this.send(req, res, base => this.acme.newOrder(req.body, base));
  }

  @Post('order/:id')
  order(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    return this.send(req, res, base => this.acme.order(req.body, base, id));
  }

  @Post('order/:id/finalize')
  finalize(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    return this.send(req, res, base => this.acme.finalize(req.body, base, id));
  }

  @Post('authz/:id')
  authz(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    return this.send(req, res, base => this.acme.authz(req.body, base, id));
  }

  @Post('chall/:id')
  challenge(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    return this.send(req, res, base => this.acme.challenge(req.body, base, id));
  }

  @Post('cert/:id')
  certificate(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    return this.send(req, res, base => this.acme.certificate(req.body, base, id));
  }

  @Post('revoke-cert')
  revoke(@Req() req: Request, @Res() res: Response) {
    return this.send(req, res, base => this.acme.revokeCert(req.body, base));
  }
}

/** Portal API: External Account Binding keys for ACME clients. */
@ApiTags('ACME')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller('acme-keys')
export class AcmeKeysController {
  constructor(private readonly acme: AcmeService) {}

  @Get() @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR)
  list(@CurrentTenant() t: string) {
    return this.acme.listEabKeys(t);
  }

  @Post() @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD)
  create(@CurrentTenant() t: string, @Body() dto: CreateEabKeyDto, @CurrentUser() u: any) {
    return this.acme.createEabKey(t, dto, { id: u?.sub || u?.id, email: u?.email });
  }

  @Delete(':id') @HttpCode(204) @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD)
  revoke(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: any) {
    return this.acme.revokeEabKey(t, id, { id: u?.sub || u?.id, email: u?.email });
  }
}
