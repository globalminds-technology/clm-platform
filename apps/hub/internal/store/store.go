// Package store is the hub's database access. The hub connects with DATABASE_URL, the
// same address as the backend, which may be a privileged role behind a transaction
// pooler (PgBouncer on Neon). Every query therefore runs in a transaction that first
// switches to the unprivileged app role (SET LOCAL ROLE), so PostgreSQL Row-Level
// Security applies, and nothing is left on the connection afterwards. Each transaction
// is scoped to one tenant (app.tenant_id); only the identity lookup by certificate
// fingerprint runs in system scope, before the tenant is known.
package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("not found")

// Store is scoped to one main gateway: mainGatewayID "" is the shared hub and sees only
// substations without a main gateway; otherwise only that main gateway's substations.
type Store struct {
	pool          *pgxpool.Pool
	mainGatewayID string
	setRole       string // SET LOCAL ROLE <app role>
}

func Open(ctx context.Context, url, appRole, mainGatewayID string) (*Store, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = 20
	cfg.ConnConfig.RuntimeParams["application_name"] = "clm-hub"
	// Unnamed statements only: a transaction pooler may hand each transaction to a
	// different server connection, where a named prepared statement would not exist.
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeDescribeExec
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	s := &Store{pool: pool, mainGatewayID: mainGatewayID, setRole: "SET LOCAL ROLE " + pgx.Identifier{appRole}.Sanitize()}
	if err := s.verifyAppRole(ctx, appRole); err != nil {
		pool.Close()
		return nil, err
	}
	return s, nil
}

// verifyAppRole refuses to start unless transactions really run as the app role and
// that role is subject to Row-Level Security.
func (s *Store) verifyAppRole(ctx context.Context, appRole string) error {
	var role string
	var bypasses bool
	err := s.tx(ctx, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx,
			`SELECT current_user::text, r.rolsuper OR r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user`,
		).Scan(&role, &bypasses)
	})
	if err != nil {
		return fmt.Errorf("cannot run as the app role %q (start the backend once so it creates the role): %w", appRole, err)
	}
	if bypasses {
		return fmt.Errorf("app role %q bypasses Row-Level Security", role)
	}
	return nil
}

// tx runs fn in a transaction as the app role.
func (s *Store) tx(ctx context.Context, fn func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, s.setRole); err != nil {
			return err
		}
		return fn(tx)
	})
}

func (s *Store) Close() { s.pool.Close() }

func (s *Store) Ping(ctx context.Context) error { return s.pool.Ping(ctx) }

func (s *Store) inTenant(ctx context.Context, tenantID string, fn func(pgx.Tx) error) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('app.tenant_id', $1, true)", tenantID); err != nil {
			return err
		}
		return fn(tx)
	})
}

type Gateway struct {
	ID                 string
	TenantID           string
	PollIntervalSec    int
	PrefetchWindowDays int
	CertExpiresAt      *time.Time
}

// GatewayByFingerprint resolves the caller from its verified client certificate.
func (s *Store) GatewayByFingerprint(ctx context.Context, fp string) (*Gateway, error) {
	var g Gateway
	err := s.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('app.is_system', 'true', true)"); err != nil {
			return err
		}
		return tx.QueryRow(ctx,
			`SELECT id, tenant_id, poll_interval_sec, prefetch_window_days, client_cert_expires_at
			   FROM gateways WHERE client_cert_fingerprint = $1 AND agent_kind = 'SUBSTATION'
			    AND main_gateway_id IS NOT DISTINCT FROM NULLIF($2, '')::uuid`, fp, s.mainGatewayID,
		).Scan(&g.ID, &g.TenantID, &g.PollIntervalSec, &g.PrefetchWindowDays, &g.CertExpiresAt)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &g, err
}

type Enrollment struct {
	TenantID  string
	GatewayID string
	TokenHash string
	Hostname  string
	IP        string
	Version   string
	OS        string
}

// ConsumeEnrollmentToken atomically marks a valid, unused token as used. The caller
// must then call ActivateSubstation in the same tenant scope.
func (s *Store) Enroll(ctx context.Context, e Enrollment, issue func() (fp, serial string, expires time.Time, err error)) (pollSec int, err error) {
	err = s.inTenant(ctx, e.TenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`UPDATE gateway_enrollment_tokens SET used_at = NOW()
			  WHERE token_hash = $1 AND gateway_id = $2 AND used_at IS NULL AND expires_at > NOW()`,
			e.TokenHash, e.GatewayID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrNotFound
		}
		fp, serial, expires, err := issue()
		if err != nil {
			return err
		}
		err = tx.QueryRow(ctx,
			`UPDATE gateways SET agent_kind = 'SUBSTATION', client_cert_fingerprint = $2, client_cert_serial = $3,
			        client_cert_expires_at = $4, hostname = $5, ip_address = $6, version = $7, os = $8,
			        status = 'ONLINE', health_state = 'HEALTHY', last_poll_at = NOW(), last_heartbeat_at = NOW(),
			        credential_hash = NULL, enrolled_at = NOW(), updated_at = NOW()
			  WHERE id = $1 AND main_gateway_id IS NOT DISTINCT FROM NULLIF($9, '')::uuid RETURNING poll_interval_sec`,
			e.GatewayID, fp, serial, expires, e.Hostname, e.IP, e.Version, e.OS, s.mainGatewayID).Scan(&pollSec)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound // the substation belongs to another main gateway
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, e.TenantID, "GATEWAY_ENROLLED", e.GatewayID, map[string]any{
			"hostname": e.Hostname, "version": e.Version, "os": e.OS, "clientCertSerial": serial, "clientCertExpiresAt": expires,
		})
	})
	return pollSec, err
}

func (s *Store) RotateCert(ctx context.Context, g *Gateway, fp, serial string, expires time.Time) error {
	return s.inTenant(ctx, g.TenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx,
			`UPDATE gateways SET client_cert_fingerprint = $2, client_cert_serial = $3, client_cert_expires_at = $4, updated_at = NOW()
			  WHERE id = $1`, g.ID, fp, serial, expires); err != nil {
			return err
		}
		return audit(ctx, tx, g.TenantID, "GATEWAY_CERT_ROTATED", g.ID, map[string]any{"clientCertSerial": serial, "clientCertExpiresAt": expires})
	})
}

type PollInfo struct {
	Version, Hostname, IP, OS string
	Metrics                   any
	KEKPublicKey              string // validated base64 X25519 public key, or ""
}

type JobRow struct {
	ID, GatewayID, TenantID, Kind, Type string
	NotBefore, ExpiresAt                time.Time
	Payload, PayloadSHA256              string
}

// Poll records the heartbeat, expires overdue jobs and returns jobs to deliver
// (excluding those the substation already holds) plus held jobs that were revoked.
func (s *Store) Poll(ctx context.Context, g *Gateway, info PollInfo, cached []string, limit int) (jobs []JobRow, revoked []string, err error) {
	metrics, _ := json.Marshal(info.Metrics)
	if cached == nil {
		cached = []string{}
	}
	err = s.inTenant(ctx, g.TenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx,
			`UPDATE gateways SET last_poll_at = NOW(), last_heartbeat_at = NOW(), status = 'ONLINE', health_state = 'HEALTHY',
			        version = COALESCE(NULLIF($2, ''), version), hostname = COALESCE(NULLIF($3, ''), hostname),
			        ip_address = COALESCE(NULLIF($4, ''), ip_address), os = COALESCE(NULLIF($5, ''), os),
			        metrics = $6, kek_public_key = COALESCE(NULLIF($7, ''), kek_public_key), updated_at = NOW()
			  WHERE id = $1`, g.ID, info.Version, info.Hostname, info.IP, info.OS, metrics, info.KEKPublicKey); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`UPDATE gateway_jobs SET status = 'EXPIRED', updated_at = NOW()
			  WHERE gateway_id = $1 AND status IN ('SCHEDULED', 'DELIVERED') AND expires_at <= NOW()`, g.ID); err != nil {
			return err
		}
		rows, err := tx.Query(ctx,
			`SELECT id, gateway_id, tenant_id, kind, type, not_before, expires_at, payload::text, payload_sha256
			   FROM gateway_jobs
			  WHERE gateway_id = $1 AND status IN ('SCHEDULED', 'DELIVERED')
			    AND not_before <= NOW() + make_interval(days => $2) AND expires_at > NOW()
			    AND NOT (id::text = ANY($3::text[]))
			  ORDER BY not_before, created_at
			  LIMIT $4`, g.ID, g.PrefetchWindowDays, cached, limit)
		if err != nil {
			return err
		}
		jobs, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (JobRow, error) {
			var j JobRow
			err := r.Scan(&j.ID, &j.GatewayID, &j.TenantID, &j.Kind, &j.Type, &j.NotBefore, &j.ExpiresAt, &j.Payload, &j.PayloadSHA256)
			return j, err
		})
		if err != nil {
			return err
		}
		if len(jobs) > 0 {
			ids := make([]string, len(jobs))
			for i, j := range jobs {
				ids[i] = j.ID
			}
			if _, err := tx.Exec(ctx,
				`UPDATE gateway_jobs SET status = 'DELIVERED', delivered_at = COALESCE(delivered_at, NOW()), updated_at = NOW()
				  WHERE id::text = ANY($1::text[]) AND status = 'SCHEDULED'`, ids); err != nil {
				return err
			}
		}
		if len(cached) > 0 {
			rows, err := tx.Query(ctx,
				`SELECT id::text FROM gateway_jobs WHERE gateway_id = $1 AND id::text = ANY($2::text[])
				    AND status IN ('CANCELLED', 'EXPIRED')`, g.ID, cached)
			if err != nil {
				return err
			}
			revoked, err = pgx.CollectRows(rows, pgx.RowTo[string])
			if err != nil {
				return err
			}
		}
		return nil
	})
	return jobs, revoked, err
}

// FailJob marks a job FAILED from the hub side (e.g. payload integrity failure).
func (s *Store) FailJob(ctx context.Context, g *Gateway, jobID, reason string) error {
	return s.inTenant(ctx, g.TenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx,
			`UPDATE gateway_jobs SET status = 'FAILED', error_message = $3, completed_at = NOW(), updated_at = NOW()
			  WHERE id = $1 AND gateway_id = $2`, jobID, g.ID, reason)
		return err
	})
}

var ErrConflict = errors.New("job is not in a state that allows this transition")

// StartJob moves a job to IN_PROGRESS. Idempotent for a job already in progress.
func (s *Store) StartJob(ctx context.Context, g *Gateway, jobID string) error {
	return s.inTenant(ctx, g.TenantID, func(tx pgx.Tx) error {
		var status string
		err := tx.QueryRow(ctx, `SELECT status FROM gateway_jobs WHERE id = $1 AND gateway_id = $2 FOR UPDATE`, jobID, g.ID).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		switch status {
		case "IN_PROGRESS":
			return nil
		case "SCHEDULED", "DELIVERED":
			_, err = tx.Exec(ctx,
				`UPDATE gateway_jobs SET status = 'IN_PROGRESS', started_at = NOW(), attempts = attempts + 1, updated_at = NOW()
				  WHERE id = $1 AND expires_at > NOW()`, jobID)
			return err
		default:
			return ErrConflict
		}
	})
}

func (s *Store) AddEvent(ctx context.Context, g *Gateway, jobID, level, message string) error {
	return s.inTenant(ctx, g.TenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`INSERT INTO gateway_job_events (tenant_id, job_id, level, message)
			 SELECT tenant_id, id, $3, $4 FROM gateway_jobs WHERE id = $1 AND gateway_id = $2`,
			jobID, g.ID, level, message)
		if err == nil && tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return err
	})
}

// CompleteJob records the final result. Idempotent when the same terminal status is reported again.
func (s *Store) CompleteJob(ctx context.Context, g *Gateway, jobID, status string, result []byte, errMsg string) error {
	return s.inTenant(ctx, g.TenantID, func(tx pgx.Tx) error {
		var current string
		err := tx.QueryRow(ctx, `SELECT status FROM gateway_jobs WHERE id = $1 AND gateway_id = $2 FOR UPDATE`, jobID, g.ID).Scan(&current)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if current == status {
			return nil
		}
		if current != "SCHEDULED" && current != "DELIVERED" && current != "IN_PROGRESS" {
			return ErrConflict
		}
		var res any
		if len(result) > 0 {
			res = string(result)
		}
		_, err = tx.Exec(ctx,
			`UPDATE gateway_jobs SET status = $2, result = $3::jsonb, error_message = NULLIF($4, ''),
			        started_at = COALESCE(started_at, NOW()), completed_at = NOW(), updated_at = NOW()
			  WHERE id = $1`, jobID, status, res, errMsg)
		return err
	})
}

func audit(ctx context.Context, tx pgx.Tx, tenantID, action, gatewayID string, meta map[string]any) error {
	b, _ := json.Marshal(meta)
	_, err := tx.Exec(ctx,
		`INSERT INTO audit_logs (tenant_id, actor_type, actor_id, actor_email, action, resource_type, resource_id, metadata, created_at)
		 VALUES ($1, 'SYSTEM', 'clm-hub', 'hub@clm.internal', $2, 'GATEWAY', $3, $4, NOW())`,
		tenantID, action, gatewayID, b)
	return err
}
