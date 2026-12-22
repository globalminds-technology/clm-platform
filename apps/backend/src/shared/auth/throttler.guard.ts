import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate-limit key: the client IP, plus the account email on sign-in and password
 * routes. Many people behind one office address can still sign in, while
 * guessing at one account from one address stays capped.
 */
@Injectable()
export class ClmThrottlerGuard extends ThrottlerGuard {
  /** RATE_LIMIT_DISABLED=true is for automated test runs only; production refuses it at startup. */
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    return process.env.RATE_LIMIT_DISABLED === 'true' || super.shouldSkip(context);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
    return email ? `${ip}|${email}` : ip;
  }
}
