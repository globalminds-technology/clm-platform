import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import PgBoss = require('pg-boss');
import type { Pool } from 'pg';
import { createAdminPool } from '../database/admin-pool';
import { beginAsAppRole } from '../database/database.module';

export interface QueueDefinition<T extends object = any> {
  name: string;
  /** Cron expression (UTC). When set, pg-boss creates one job per slot across all instances. */
  cron?: string;
  retryLimit?: number;
  retryDelaySeconds?: number;
  retryBackoff?: boolean;
  expireInSeconds?: number;
  /** Jobs fetched per poll by this instance. */
  batchSize?: number;
  /** Jobs this instance runs side by side (default 1). Use more where one job can wait long on someone else's service. */
  workers?: number;
  handler: (job: PgBoss.JobWithMetadata<T>) => Promise<unknown>;
}

/**
 * Durable background jobs on PostgreSQL (pg-boss).
 * - Jobs survive restarts and are retried with backoff.
 * - Each job runs once even with several backend instances.
 * - Cron schedules fire once per slot cluster-wide.
 *
 * JOBS_ENABLED=false  disables pg-boss entirely (send() becomes a logged no-op).
 * JOBS_WORKER=false   this instance only enqueues; it runs no workers or schedules.
 */
const JOBS_SETUP_LOCK = 728411904;

@Injectable()
export class JobsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(JobsService.name);
  private readonly definitions = new Map<string, QueueDefinition>();
  private boss: PgBoss | null = null;
  private pool: Pool | null = null;
  private started = false;
  /** Resolves when the runner finished starting (development starts it in the background). */
  private ready: Promise<void> | null = null;

  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return this.config.get<string>('JOBS_ENABLED') !== 'false';
  }

  get isWorker(): boolean {
    return this.config.get<string>('JOBS_WORKER') !== 'false';
  }

  get isRunning(): boolean {
    return this.started;
  }

  /** Register a queue and its handler. Call from onModuleInit (before bootstrap). */
  register<T extends object>(def: QueueDefinition<T>): void {
    if (this.started) throw new Error(`Queue ${def.name} registered after job runner start`);
    this.definitions.set(def.name, def as QueueDefinition);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled) {
      this.logger.warn('Background jobs disabled (JOBS_ENABLED=false)');
      return;
    }
    // Setting up every queue is many round trips to the database. Production waits for it, so a
    // broken job runner stops the deploy. Elsewhere the server starts listening straight away and
    // send() waits for the runner, so no job is lost.
    if (process.env.NODE_ENV === 'production') {
      await this.startRunner();
      return;
    }
    this.logger.log('Background jobs are starting in the background');
    this.ready = this.startRunner().catch(err => {
      this.logger.error(`Background jobs failed to start: ${err?.message || err}`);
    });
  }

  private async startRunner(): Promise<void> {
    this.pool = createAdminPool(key => this.config.get<string>(key), { max: 5 });
    const pool = this.pool;
    // pg-boss connects with the migration role but always works as the app role, which owns
    // the pgboss schema. Each statement runs in its own transaction with SET LOCAL ROLE, so
    // this also holds behind a transaction pooler (PgBouncer on Neon), where a session-level
    // role does not stick. pg-boss texts that carry their own BEGIN/COMMIT only raise notices.
    const begin = beginAsAppRole(this.config.get<string>('POSTGRES_APP_USER') || 'clm_app');
    const executeSql = async (text: string, values: any[]) => {
      const client = await pool.connect();
      try {
        await client.query(begin);
        const result = await client.query(text, values);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    };
    this.boss = new PgBoss({
      db: { executeSql },
      schema: 'pgboss',
      supervise: this.isWorker,
      schedule: this.isWorker,
      deleteAfterDays: 7,
    });
    this.boss.on('error', err => this.logger.error(`pg-boss: ${err.message}`));
    await this.boss.start();

    // Queue setup is serialized across instances: concurrent create_queue calls deadlock.
    // The lock is held by an open transaction (released by COMMIT), never by the session,
    // so it cannot outlive this setup on a pooled server connection.
    const lock = await pool.connect();
    let locked = false;
    try {
      await lock.query(`BEGIN; SELECT pg_advisory_xact_lock(${JOBS_SETUP_LOCK});`);
      locked = true;
      for (const def of this.definitions.values()) {
        const options = {
          name: def.name,
          retryLimit: def.retryLimit ?? 3,
          retryDelay: def.retryDelaySeconds ?? 60,
          retryBackoff: def.retryBackoff ?? true,
          expireInSeconds: def.expireInSeconds ?? 900,
        };
        if (await this.boss.getQueue(def.name)) await this.boss.updateQueue(def.name, options);
        else await this.boss.createQueue(def.name, options);
        if (!this.isWorker) continue;
        if (def.cron) await this.boss.schedule(def.name, def.cron, {}, { tz: 'UTC' });
        else await this.boss.unschedule(def.name).catch(() => undefined); // drop a stale schedule
      }
    } finally {
      if (locked) await lock.query('COMMIT').catch(() => undefined);
      else await lock.query('ROLLBACK').catch(() => undefined);
      lock.release();
    }

    if (this.isWorker) {
      for (const def of this.definitions.values()) {
        for (let i = 0; i < (def.workers ?? 1); i++) {
          await this.boss.work(
            def.name,
            { batchSize: def.batchSize ?? 1, includeMetadata: true, pollingIntervalSeconds: 5 },
            async (jobs: PgBoss.JobWithMetadata<any>[]) => {
              for (const job of jobs) await def.handler(job);
            },
          );
        }
      }
    }
    this.started = true;
    this.logger.log(
      `Background jobs started (${this.definitions.size} queues, ${this.isWorker ? 'worker' : 'producer only'}): ${[
        ...this.definitions.keys(),
      ].join(', ')}`,
    );
  }

  async onApplicationShutdown(): Promise<void> {
    await this.ready;
    if (this.boss) {
      await this.boss.stop({ graceful: true, timeout: 10_000 }).catch(() => undefined);
      this.boss = null;
    }
    if (this.pool) {
      await this.pool.end().catch(() => undefined);
      this.pool = null;
    }
    this.started = false;
  }

  /** Enqueue a job. Returns the job id, or null when deduplicated by singletonKey/slot. */
  async send<T extends object>(name: string, data: T, options: PgBoss.SendOptions = {}): Promise<string | null> {
    if (this.ready) await this.ready;
    if (!this.boss || !this.started) {
      this.logger.warn(`Job ${name} not queued: background jobs are not running`);
      return null;
    }
    return this.boss.send(name, data, options);
  }

  async queueSizes(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    if (!this.boss || !this.started) return out;
    for (const name of this.definitions.keys()) out[name] = await this.boss.getQueueSize(name);
    return out;
  }
}
