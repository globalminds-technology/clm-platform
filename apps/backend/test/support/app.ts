import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { createAdminPool } from '../../src/shared/database/admin-pool';
import { assertLocalTestDatabase, env } from './env';

export interface TestApi {
  app: INestApplication;
  base: string;
  /** Superuser pool for setup/cleanup and RLS checks (bypasses nothing by itself: see asTenant). */
  admin: Pool;
  call: (path: string, opts?: CallOptions) => Promise<{ status: number; json: any; headers: Headers }>;
  close: () => Promise<void>;
}

export interface CallOptions {
  method?: string;
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * Boots the real AppModule in-process (same HTTP setup as main.ts) on a free
 * port. Background jobs, rate limits and outgoing email are off.
 */
export async function startApp(): Promise<TestApi> {
  assertLocalTestDatabase();
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JOBS_ENABLED: 'false',
    RATE_LIMIT_DISABLED: 'true',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    AWS_MARKETPLACE_PRODUCT_CODE: '',
    AWS_ACCESS_KEY_ID: '',
    AWS_SECRET_ACCESS_KEY: '',
  });
  // Imported after the environment is set: some modules read it at load time.
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/app.setup');

  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  const base = `${(await app.getUrl()).replace('[::1]', '127.0.0.1')}/api/v1`;
  const admin = createAdminPool(env, { max: 2 });

  const call: TestApi['call'] = async (path, opts = {}) => {
    const res = await fetch(base + path, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...opts.headers,
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: any = text;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { status: res.status, json, headers: res.headers };
  };

  return {
    app,
    base,
    admin,
    call,
    close: async () => {
      await app.close();
      await admin.end().catch(() => undefined);
    },
  };
}
