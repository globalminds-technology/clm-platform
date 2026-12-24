import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { NotificationsService } from './notifications.service';

/** Every signed-in user sees only their own notifications. */
@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  async list(@CurrentTenant() t: string, @CurrentUser() u: any, @Query('limit') limit?: string) {
    const n = Number(limit);
    const [items, unread] = await Promise.all([
      this.notifications.list(t, u.id, Number.isFinite(n) && n > 0 ? n : 30),
      this.notifications.unreadCount(t, u.id),
    ]);
    return { items, unread };
  }

  @Get('unread-count')
  async unread(@CurrentTenant() t: string, @CurrentUser() u: any) {
    return { unread: await this.notifications.unreadCount(t, u.id) };
  }

  @Post('read-all') @HttpCode(HttpStatus.OK)
  async readAll(@CurrentTenant() t: string, @CurrentUser() u: any) {
    await this.notifications.markAllRead(t, u.id);
    return { ok: true };
  }

  @Post(':id/read') @HttpCode(HttpStatus.OK)
  async read(@CurrentTenant() t: string, @CurrentUser() u: any, @Param('id', ParseUUIDPipe) id: string) {
    await this.notifications.markRead(t, u.id, id);
    return { ok: true };
  }
}
