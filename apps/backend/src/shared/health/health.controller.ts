import { Controller, Get, Res } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { HealthService, type Readiness } from './health.service';

@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** The process is alive (no dependencies checked: a DB outage must not restart every pod). */
  @Get('liveness')
  @ApiOperation({ summary: 'Liveness probe endpoint' })
  @ApiResponse({ status: 200, description: 'Service is alive' })
  getLiveness() {
    return {
      status: 'UP',
      timestamp: new Date().toISOString(),
    };
  }

  /** 200 when the instance can serve requests (READY or DEGRADED), 503 otherwise. */
  @Get('readiness')
  @ApiOperation({ summary: 'Readiness probe: database reachable, schema up to date, not shutting down' })
  @ApiResponse({ status: 200, description: 'Ready (or degraded: background jobs down)' })
  @ApiResponse({ status: 503, description: 'Not ready' })
  async getReadiness(@Res({ passthrough: true }) res: Response): Promise<Readiness> {
    const r = await this.health.readiness();
    res.status(r.status === 'NOT_READY' ? 503 : 200);
    res.setHeader('Cache-Control', 'no-store');
    return r;
  }
}
