import { Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, HttpStatus, Logger, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import * as crypto from 'crypto';
import { Permission, type MarketplaceDimension } from '@clm/shared-types';
import { Public } from '../../shared/auth/public.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { AuthService } from '../../shared/auth/auth.service';
import { authAppOf, setAuthCookies } from '../../shared/auth/auth-cookies';
import { clientIp } from '../security/security-events.service';
import { MarketplaceService } from './marketplace.service';
import { AwsMarketplaceClient } from './aws-marketplace.client';
import { ChangeRequestDto, CompleteOnboardingDto, DimensionDto, UpdateChangeRequestDto } from './marketplace.dto';

/** AWS-facing endpoints: fulfillment URL, SNS topics, EventBridge API destination. */
@ApiTags('Marketplace')
@Controller('marketplace/aws')
export class MarketplacePublicController {
  private readonly logger = new Logger(MarketplacePublicController.name);
  constructor(
    private readonly marketplace: MarketplaceService,
    private readonly aws: AwsMarketplaceClient,
    private readonly auth: AuthService,
  ) {}

  /** Fulfillment URL: AWS POSTs the buyer here (form field x-amzn-marketplace-token). */
  @Public()
  @Post('register')
  @ApiOperation({ summary: 'AWS Marketplace fulfillment URL' })
  async register(@Body() body: Record<string, string>, @Query('x-amzn-marketplace-token') q: string | undefined, @Res() res: Response) {
    const portal = (process.env.PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
    try {
      const target = await this.marketplace.register(body?.['x-amzn-marketplace-token'] || q || '');
      return res.redirect(303, target);
    } catch (e: any) {
      this.logger.warn(`Marketplace registration failed: ${e.message}`);
      return res.redirect(303, `${portal}/marketplace/onboard?error=${encodeURIComponent('We could not confirm your AWS Marketplace subscription. Open the product again from AWS Marketplace or contact support.')}`);
    }
  }

  @Public()
  @Get('onboarding')
  onboarding(@Query('token') token: string) {
    return this.marketplace.onboardingInfo(token);
  }

  @Public()
  @Post('onboarding/complete')
  @HttpCode(HttpStatus.CREATED)
  async complete(@Body() dto: CompleteOnboardingDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { tenant, adminUser } = await this.marketplace.completeOnboarding(dto);
    const app = authAppOf(req);
    const tokens = await this.auth.createTokensForUser(adminUser, { app, ip: clientIp(req), userAgent: String(req.headers['user-agent'] || '') });
    setAuthCookies(res, tokens, app);
    return { tenant, user: adminUser, tokens };
  }

  /** SNS HTTPS subscription (subscription and entitlement topics). Body arrives as text/plain JSON. */
  @Public()
  @Post('sns')
  @HttpCode(HttpStatus.OK)
  async sns(@Req() req: Request) {
    let m: Record<string, any>;
    try {
      m = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
      throw new UnauthorizedException('Not an SNS message');
    }
    const topics = (process.env.AWS_MARKETPLACE_SNS_TOPIC_ARNS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!topics.length || !topics.includes(m?.TopicArn)) throw new ForbiddenException('Topic is not allowed');
    if (!(await this.aws.verifySns(m))) throw new UnauthorizedException('SNS signature is invalid');
    if (m.Type === 'SubscriptionConfirmation') {
      await this.aws.confirmSnsSubscription(m.SubscribeURL);
      return { confirmed: true };
    }
    if (m.Type !== 'Notification') return { ignored: m.Type };
    let msg: Record<string, any>;
    try {
      msg = JSON.parse(m.Message);
    } catch {
      return { ignored: 'non-JSON message' };
    }
    return this.marketplace.handleEvent('SNS', m.MessageId, msg);
  }

  /** EventBridge API destination (agreement / license events). Authenticated with a shared API key header. */
  @Public()
  @Post('events')
  @HttpCode(HttpStatus.OK)
  events(@Headers('x-certflow-events-key') key: string | undefined, @Body() body: Record<string, any>) {
    const want = process.env.AWS_MARKETPLACE_EVENTS_KEY || '';
    const ok = !!want && !!key && key.length === want.length && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(want));
    if (!ok) throw new UnauthorizedException('Invalid events key');
    if (body?.source !== 'aws.marketplace') return { ignored: body?.source };
    return this.marketplace.handleEvent('EVENTBRIDGE', String(body.id || crypto.randomUUID()), body);
  }
}

/** Tenant billing (account console + portal). */
@ApiTags('Account')
@ApiBearerAuth()
@Controller('account/billing')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TenantBillingController {
  constructor(private readonly marketplace: MarketplaceService) {}

  @Get()
  @RequirePermission(Permission.BILLING_READ, Permission.ACCOUNT_MANAGE)
  view(@CurrentTenant() t: string) {
    return this.marketplace.tenantBilling(t);
  }

  @Post('change-requests')
  @RequirePermission(Permission.ACCOUNT_MANAGE)
  request(@CurrentTenant() t: string, @Body() dto: ChangeRequestDto, @CurrentUser() u: any) {
    return this.marketplace.requestChange(t, dto, u);
  }

  @Delete('change-requests/:id')
  @RequirePermission(Permission.ACCOUNT_MANAGE)
  withdraw(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.marketplace.withdrawChange(t, id);
  }
}

/** Owner area: marketplace subscriptions, metering health, dimensions, change requests. */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/marketplace')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermission(Permission.PLATFORM_BILLING)
export class OwnerMarketplaceController {
  constructor(private readonly marketplace: MarketplaceService) {}

  @Get()
  overview() {
    return this.marketplace.overview();
  }

  @Post('subscriptions/:id/sync')
  @HttpCode(HttpStatus.OK)
  sync(@Param('id', ParseUUIDPipe) id: string) {
    return this.marketplace.syncEntitlements(id);
  }

  @Post('metering/run')
  @HttpCode(HttpStatus.OK)
  meterNow() {
    return this.marketplace.runMeteringNow();
  }

  @Put('dimensions')
  dimension(@Body() d: DimensionDto) {
    return this.marketplace.upsertDimension(d as MarketplaceDimension);
  }

  @Patch('change-requests/:id')
  change(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateChangeRequestDto, @CurrentUser() u: any) {
    return this.marketplace.updateChange(id, dto, u);
  }
}
