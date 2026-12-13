import { BeforeApplicationShutdown, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../database/database.module';
import { listMigrations, resolveMigrationsDir } from '../database/migrator';
import { JobsService } from '../jobs/jobs.service';
import { KeycloakClient } from '../../modules/identity/keycloak.client';

export type ComponentState = 'UP' | 'DOWN' | 'DISABLED';

export interface Readiness {
  status: 'READY' | 'DEGRADED' | 'NOT_READY';
  version: string;
  database: ComponentState;
  migrations: 'UP_TO_DATE' | 'PENDING' | 'UNKNOWN';
  jobs: ComponentState;
  /** Company SSO (Keycloak). Optional: DOWN degrades, password sign-in still works. */
  sso: ComponentState;
  shuttingDown: boolean;
  timestamp: string;
}

const DB_CHECK_TIMEOUT_MS = 2000;

/**
 * Real readiness: the API takes traffic only when it can reach the database
 * and the schema matches this build. Background jobs being down makes the
 * instance DEGRADED (requests still work, renewals and alerts do not).
 * During shutdown it reports NOT_READY first, so the load balancer stops
 * sending traffic before connections close (SHUTDOWN_DRAIN_SECONDS).
 */
@Injectable()
export class HealthService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(HealthService.name);
  private shuttingDown = false;
  private readonly expectedMigrations: string[];

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly jobs: JobsService,
    @Optional() private readonly keycloak?: KeycloakClient,
  ) {
    try {
      this.expectedMigrations = listMigrations(resolveMigrationsDir()).map(m => m.version);
    } catch {
      this.expectedMigrations = [];
    }
  }

  async beforeApplicationShutdown(signal?: string) {
    this.shuttingDown = true;
    const drain = Number(process.env.SHUTDOWN_DRAIN_SECONDS || 0);
    if (drain > 0) {
      this.logger.log(`Shutdown (${signal ?? 'signal'}): reporting NOT_READY for ${drain}s before closing`);
      await new Promise(r => setTimeout(r, drain * 1000));
    }
  }

  async readiness(): Promise<Readiness> {
    let database: ComponentState = 'DOWN';
    let migrations: Readiness['migrations'] = 'UNKNOWN';
    try {
      const applied = await withTimeout(
        this.pool.query<{ version: string }>('SELECT version FROM schema_migrations'),
        DB_CHECK_TIMEOUT_MS,
      );
      database = 'UP';
      const have = new Set(applied.rows.map(r => r.version));
      migrations = this.expectedMigrations.length ? (this.expectedMigrations.every(v => have.has(v)) ? 'UP_TO_DATE' : 'PENDING') : 'UNKNOWN';
    } catch (err: any) {
      this.logger.warn(`Readiness: database check failed: ${err.message}`);
    }
    const jobs: ComponentState = !this.jobs.enabled ? 'DISABLED' : this.jobs.isRunning ? 'UP' : 'DOWN';
    const sso: ComponentState = this.keycloak ? await this.keycloak.status() : 'DISABLED';
    const ready = !this.shuttingDown && database === 'UP' && migrations !== 'PENDING';
    return {
      status: !ready ? 'NOT_READY' : jobs === 'DOWN' || sso === 'DOWN' ? 'DEGRADED' : 'READY',
      version: process.env.APP_VERSION || process.env.GIT_SHA || 'dev',
      database,
      migrations,
      jobs,
      sso,
      shuttingDown: this.shuttingDown,
      timestamp: new Date().toISOString(),
    };
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<T>((_, reject) => (t = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms)))]).finally(() =>
    clearTimeout(t),
  );
}
