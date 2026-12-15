import { CanActivate, GoneException, Injectable } from '@nestjs/common';

/**
 * The legacy Node agent protocol (shared-secret heartbeat + push commands) is kept
 * only for development and migration. Enabled when LEGACY_INGRESS=true, or by
 * default outside production. Production substations use the Go hub (mTLS, signed jobs).
 */
export function legacyIngressEnabled(): boolean {
  const v = process.env.LEGACY_INGRESS;
  if (v !== undefined && v !== '') return v === 'true';
  return process.env.NODE_ENV !== 'production';
}

@Injectable()
export class LegacyIngressGuard implements CanActivate {
  canActivate(): boolean {
    if (!legacyIngressEnabled()) {
      throw new GoneException('The legacy gateway agent is disabled. Install the Go substation (see install.sh).');
    }
    return true;
  }
}
