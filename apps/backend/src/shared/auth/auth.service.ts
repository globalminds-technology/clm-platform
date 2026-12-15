import { Injectable, UnauthorizedException, ForbiddenException, BadRequestException, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { UsersService } from '../../modules/users/users.service';
import { CryptoService } from '../crypto/crypto.service';
import { MailService } from '../mail/mail.service';
import { TenantContextService } from '../tenancy/tenant-context.service';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { type User } from '@clm/shared-types';
import { Optional } from '@nestjs/common';
import { SecurityEventsService } from '../../modules/security/security-events.service';
import { IssuedTokens, SessionMeta, SessionsService } from './sessions.service';

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export type AuthTokens = IssuedTokens;

/** Wrong guesses allowed on one password reset code before it is burned. */
const MAX_RESET_ATTEMPTS = 5;

export interface AuthResult {
  tokens: AuthTokens;
  user: User;
  tenant?: any;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly cryptoService: CryptoService,
    private readonly mailService: MailService,
    private readonly tenantContextService: TenantContextService,
    private readonly sessions: SessionsService,
    @Optional() private readonly security?: SecurityEventsService,
  ) {}


  /** Starts a revocable session for a signed-in user and returns its tokens. */
  async createTokensForUser(
    user: { id: string; email: string; tenantId: string; role: any },
    meta: SessionMeta = {},
  ): Promise<IssuedTokens> {
    return this.sessions.issue({ id: user.id, email: user.email, tenantId: user.tenantId, role: user.role }, meta);
  }

  async login(dto: LoginDto, meta: RequestMeta & SessionMeta = {}): Promise<AuthResult> {
    const sec = (e: Partial<Parameters<SecurityEventsService['record']>[0]> & { eventType: string; message: string }) =>
      void this.security?.record({ category: 'AUTH', severity: 'INFO', sourceIp: meta.ip, userAgent: meta.userAgent, actorEmail: dto.email, ...e } as any);
    const userWithPassword = await this.usersService.findByEmailGlobal(dto.email);
    if (!userWithPassword) {
      sec({ eventType: 'LOGIN_FAILED', severity: 'LOW', outcome: 'FAILURE', message: 'Sign-in failed: unknown account', details: { reason: 'unknown_account' } });
      throw new UnauthorizedException('Invalid email or password');
    }

    // SSO-only accounts have no password.
    const isMatch = !!userWithPassword.passwordHash && (await this.cryptoService.verifyPassword(
      dto.password,
      userWithPassword.passwordHash,
    ));
    if (!isMatch) {
      this.logger.warn(`Failed login attempt for email: ${dto.email}`);
      sec({
        tenantId: userWithPassword.tenantId, actorId: userWithPassword.id, eventType: 'LOGIN_FAILED', severity: 'LOW', outcome: 'FAILURE',
        message: userWithPassword.passwordHash ? 'Sign-in failed: wrong password' : 'Password sign-in attempted on an SSO-only account',
        details: { reason: userWithPassword.passwordHash ? 'bad_password' : 'sso_only' },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!['ACTIVE', 'INVITED'].includes(String((userWithPassword as any).status || 'ACTIVE'))) {
      sec({ tenantId: userWithPassword.tenantId, actorId: userWithPassword.id, eventType: 'LOGIN_BLOCKED', severity: 'MEDIUM', outcome: 'BLOCKED', message: 'Sign-in blocked: user account is not active' });
      throw new ForbiddenException('Your account is not active. Contact your administrator.');
    }

    // Enforce tenant suspension / status check
    const tenantRow = await this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query('SELECT status, password_login_enabled FROM tenants WHERE id = $1;', [
        userWithPassword.tenantId,
      ]);
      return res.rows[0] as { status?: string; password_login_enabled?: boolean } | undefined;
    });
    const tenantStatus = tenantRow?.status;
    // Company SSO enforced: only a Tenant Admin keeps password sign-in (break-glass).
    if (tenantRow?.password_login_enabled === false && userWithPassword.role !== 'TENANT_ADMIN' && userWithPassword.role !== 'SUPER_ADMIN') {
      sec({ tenantId: userWithPassword.tenantId, actorId: userWithPassword.id, eventType: 'LOGIN_BLOCKED', severity: 'LOW', outcome: 'BLOCKED', message: 'Password sign-in blocked: company SSO is required' });
      throw new ForbiddenException('Your organization requires company single sign-on. Use "Continue with SSO".');
    }

    if (tenantStatus && ['SUSPENDED', 'DEACTIVATED', 'DECOMMISSIONED', 'REJECTED'].includes(tenantStatus)) {
      this.logger.warn(`Blocked login for suspended tenant ${userWithPassword.tenantId} (${dto.email})`);
      sec({ tenantId: userWithPassword.tenantId, actorId: userWithPassword.id, eventType: 'LOGIN_BLOCKED', severity: 'MEDIUM', outcome: 'BLOCKED', message: 'Sign-in blocked: organization is suspended' });
      throw new ForbiddenException('Your organization workspace is currently suspended. Contact support.');
    }

    // Update last login timestamp in tenant context
    await this.usersService.updateLastLogin(userWithPassword.tenantId, userWithPassword.id);

    const tokens = await this.createTokensForUser(userWithPassword, meta);

    // Strip out passwordHash
    const { passwordHash: _, ...safeUser } = userWithPassword;

    this.logger.log(`User logged in successfully: ${userWithPassword.id} (${userWithPassword.email})`);
    sec({
      tenantId: userWithPassword.tenantId, actorId: userWithPassword.id, actorEmail: userWithPassword.email, eventType: 'LOGIN_SUCCEEDED',
      message: 'Signed in with password', details: { method: 'password', role: userWithPassword.role },
    });

    return {
      tokens,
      user: safeUser,
    };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string; devCode?: string }> {
    const user = await this.usersService.findByEmailGlobal(dto.email);
    if (!user) {
      // Return generic message to prevent email account enumeration attacks
      return {
        message: 'If an account with that email exists, password reset instructions have been sent.',
      };
    }

    // Generate random 6-digit numeric verification code
    const resetCode = crypto.randomInt(100000, 1000000).toString();
    const tokenHash = crypto.createHash('sha256').update(resetCode).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes expiration

    await this.tenantContextService.withSystemContext(async client => {
      // Invalidate existing unused tokens for this email
      await client.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE email = $1 AND used_at IS NULL;',
        [dto.email.toLowerCase().trim()],
      );

      await client.query(
        `INSERT INTO password_reset_tokens (email, token_hash, expires_at)
         VALUES ($1, $2, $3);`,
        [dto.email.toLowerCase().trim(), tokenHash, expiresAt],
      );
    });

    // Dispatch email (or fallback to console box)
    await this.mailService.sendPasswordResetEmail({
      email: user.email,
      name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
      resetCode,
      expiresInMinutes: 15,
    });

    this.logger.log(`Password reset code generated and dispatched for email: ${dto.email}`);

    return {
      message: 'If an account with that email exists, password reset instructions have been sent.',
      // Only in local development, never in production or shared environments.
      devCode: process.env.NODE_ENV === 'development' || process.env.EXPOSE_RESET_CODE === 'true' ? resetCode : undefined,
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const email = dto.email.toLowerCase().trim();
    const tokenHash = crypto.createHash('sha256').update(dto.token.trim()).digest('hex');
    const invalid = 'Invalid or expired password reset verification code. Please request a new code.';

    // Only the newest live code counts; every wrong guess is counted and the
    // code is burned after MAX_RESET_ATTEMPTS, so it cannot be brute-forced.
    const outcome = await this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        `SELECT id, token_hash, failed_attempts FROM password_reset_tokens
          WHERE email = $1 AND used_at IS NULL AND expires_at > NOW()
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [email],
      );
      const row = res.rows[0];
      if (!row) return { ok: false as const };
      const match = row.token_hash.length === tokenHash.length
        && crypto.timingSafeEqual(Buffer.from(row.token_hash), Buffer.from(tokenHash));
      if (!match) {
        const attempts = Number(row.failed_attempts) + 1;
        await client.query(
          `UPDATE password_reset_tokens SET failed_attempts = $2::int, used_at = CASE WHEN $2::int >= $3::int THEN NOW() ELSE used_at END WHERE id = $1`,
          [row.id, attempts, MAX_RESET_ATTEMPTS],
        );
        return { ok: false as const, locked: attempts >= MAX_RESET_ATTEMPTS };
      }
      await client.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [row.id]);
      return { ok: true as const };
    });

    if (!outcome.ok) {
      if (outcome.locked) {
        this.logger.warn(`Password reset code locked after too many wrong attempts for ${email}`);
        void this.security?.record({ category: 'AUTH', severity: 'MEDIUM', outcome: 'BLOCKED', eventType: 'PASSWORD_RESET_LOCKED', actorEmail: email,
          message: 'Password reset code locked after too many wrong attempts' } as any);
      }
      throw new BadRequestException(invalid);
    }

    // Hash the new password with Argon2id OWASP parameters
    const newPasswordHash = await this.cryptoService.hashPassword(dto.newPassword);
    const userIds = await this.tenantContextService.withSystemContext(async client =>
      (await client.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE email = $2 RETURNING id;', [newPasswordHash, email]))
        .rows.map(r => r.id as string));

    // A new password ends every existing sign-in.
    for (const id of userIds) await this.sessions.revokeAllForUser(id, 'PASSWORD_RESET');

    this.logger.log(`Password reset successfully executed for user: ${dto.email}`);

    return {
      message: 'Password has been successfully reset. You can now sign in with your new password.',
    };
  }
}
