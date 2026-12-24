import { Injectable, Logger } from '@nestjs/common';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { MailService } from '../../shared/mail/mail.service';

export interface Recipient {
  userId: string;
  email: string;
}

export interface NoticeInput {
  kind: string;
  title: string;
  body: string;
  linkTab?: string;
  requestId?: string;
  /** Same key for the same person = the notice is created (and emailed) only once. */
  dedupeKey?: string;
  /** Email text; when left out only the in-app notice is created. */
  emailText?: string;
}

export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  body: string;
  linkTab: string | null;
  requestId: string | null;
  read: boolean;
  createdAt: string;
}

/** In-app notifications (the bell) plus the matching email. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly mail: MailService,
  ) {}

  /** Creates one notice per person (skipping repeats) and emails the ones that are new. */
  async notify(tenantId: string, recipients: Recipient[], n: NoticeInput): Promise<number> {
    const unique = [...new Map(recipients.filter(r => r.userId).map(r => [r.userId, r])).values()];
    if (!unique.length) return 0;
    const created: Recipient[] = [];
    await this.tenantContext.withTenantContext(tenantId, async c => {
      for (const r of unique) {
        const res = await c.query(
          `INSERT INTO notifications (tenant_id, user_id, kind, title, body, link_tab, request_id, dedupe_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id`,
          [tenantId, r.userId, n.kind, n.title.slice(0, 255), n.body, n.linkTab ?? null, n.requestId ?? null, n.dedupeKey ?? null],
        );
        if (res.rows[0]) created.push(r);
      }
    });
    if (n.emailText) {
      for (const r of created) {
        if (!r.email) continue;
        try {
          await this.mail.sendNotice(r.email, n.title, n.emailText);
        } catch (e: any) {
          this.logger.warn(`Notice email to ${r.email} failed: ${e.message}`);
        }
      }
    }
    return created.length;
  }

  /** Active Tenant Admins of a company (they get the escalations). */
  async tenantAdmins(tenantId: string): Promise<Recipient[]> {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const rows = (await c.query(`SELECT id, email FROM users WHERE role = 'TENANT_ADMIN' AND status = 'ACTIVE'`)).rows;
      return rows.map((u: any) => ({ userId: u.id, email: u.email }));
    });
  }

  /** Active users whose role is one of `roles` (used to reach everyone who may do the next step). */
  async usersWithRoles(tenantId: string, roles: string[]): Promise<Recipient[]> {
    if (!roles.length) return [];
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const rows = (await c.query(`SELECT id, email FROM users WHERE role = ANY($1::text[]) AND status = 'ACTIVE'`, [roles])).rows;
      return rows.map((u: any) => ({ userId: u.id, email: u.email }));
    });
  }

  async list(tenantId: string, userId: string, limit = 30): Promise<NotificationView[]> {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const rows = (
        await c.query(
          `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
          [userId, Math.min(Math.max(limit, 1), 100)],
        )
      ).rows;
      return rows.map((r: any) => ({
        id: r.id, kind: r.kind, title: r.title, body: r.body, linkTab: r.link_tab, requestId: r.request_id,
        read: !!r.read_at, createdAt: new Date(r.created_at).toISOString(),
      }));
    });
  }

  async unreadCount(tenantId: string, userId: string): Promise<number> {
    return this.tenantContext.withTenantContext(tenantId, async c =>
      Number((await c.query(`SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [userId])).rows[0].count),
    );
  }

  async markRead(tenantId: string, userId: string, id: string): Promise<void> {
    await this.tenantContext.withTenantContext(tenantId, c =>
      c.query(`UPDATE notifications SET read_at = NOW() WHERE id = $1 AND user_id = $2 AND read_at IS NULL`, [id, userId]),
    );
  }

  async markAllRead(tenantId: string, userId: string): Promise<void> {
    await this.tenantContext.withTenantContext(tenantId, c =>
      c.query(`UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`, [userId]),
    );
  }
}
