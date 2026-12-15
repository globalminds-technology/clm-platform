import { EventEmitter } from 'events';

/**
 * In-process signal that sessions were revoked directly in the database
 * (user suspended, role changed, tenant suspended). SessionsService drops its
 * cached session checks for them, so this instance refuses the old tokens at
 * once instead of after the cache period. Other instances catch up within
 * SESSION_CHECK_CACHE_SECONDS.
 * Emit after the transaction commits, or a request in between could cache the
 * old state again.
 */
export interface SessionRevocation {
  userId?: string;
  tenantId?: string;
}

const bus = new EventEmitter();
bus.setMaxListeners(50);

export function notifySessionsRevoked(r: SessionRevocation): void {
  bus.emit('revoked', r);
}

export function onSessionsRevoked(listener: (r: SessionRevocation) => void): () => void {
  bus.on('revoked', listener);
  return () => bus.off('revoked', listener);
}
