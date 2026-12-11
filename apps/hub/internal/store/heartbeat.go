package store

import (
	"context"
	"encoding/json"
	"time"
)

// HubInfo is what one hub process reports about itself (table hub_instances).
type HubInfo struct {
	InstanceID, Hostname, ListenAddr, Version string
	StartedAt                                 time.Time
	CACertExpiresAt, ServerCertExpiresAt      time.Time
	SigningKeyFingerprint                     string
}

// Heartbeat upserts this hub's row. hub_instances is platform data (no tenant rows, no RLS).
func (s *Store) Heartbeat(ctx context.Context, h HubInfo, stats map[string]int64) error {
	b, _ := json.Marshal(stats)
	_, err := s.pool.Exec(ctx,
		`INSERT INTO hub_instances (instance_id, hostname, listen_addr, version, started_at, last_heartbeat_at,
		                            ca_cert_expires_at, server_cert_expires_at, signing_key_fingerprint, stats)
		 VALUES ($1, $2, $3, $4, $5, NOW(), $6, $7, $8, $9)
		 ON CONFLICT (instance_id) DO UPDATE SET hostname = EXCLUDED.hostname, listen_addr = EXCLUDED.listen_addr,
		   version = EXCLUDED.version, started_at = EXCLUDED.started_at, last_heartbeat_at = NOW(),
		   ca_cert_expires_at = EXCLUDED.ca_cert_expires_at, server_cert_expires_at = EXCLUDED.server_cert_expires_at,
		   signing_key_fingerprint = EXCLUDED.signing_key_fingerprint, stats = EXCLUDED.stats`,
		h.InstanceID, h.Hostname, h.ListenAddr, h.Version, h.StartedAt, h.CACertExpiresAt, h.ServerCertExpiresAt,
		h.SigningKeyFingerprint, b)
	return err
}
