# Local Infrastructure (Docker Compose)

Provides containerized PostgreSQL 16 and Redis 7 for local development of the CLM Platform.

## Quick Start

1. Start all containers in the background:
   ```bash
   docker compose up -d
   ```

2. Check container status and health:
   ```bash
   docker compose ps
   ```

3. View real-time logs:
   ```bash
   docker compose logs -f
   ```

4. Stop containers:
   ```bash
   docker compose down
   ```

5. Reset data volumes (destructive clean):
   ```bash
   docker compose down -v
   ```

---

## Database Architecture & Row-Level Security (RLS)

- **Database Name:** `clm_db`
- **Superuser:** `postgres` / `postgres` (Runs schema migrations only)
- **Application Role:** `clm_app` / `clm_app_secret` (`NOBYPASSRLS`)

### How RLS Works at Runtime:
Every NestJS database transaction sets the active tenant context before executing queries:

```sql
BEGIN;
SET LOCAL app.tenant_id = 'a0000000-0000-0000-0000-000000000001';
SELECT * FROM certificates; -- Only returns certificates belonging to Acme Corp!
COMMIT;
```

If a query executes without setting `app.tenant_id`, the RLS policy evaluates to false and returns 0 rows, completely preventing cross-tenant data leaks.


## Substation hub (Go)

Substations (the Go agent installed in customer networks) talk only to the hub,
over outbound mTLS. To run it locally:

```bash
cd apps/hub
go run ./cmd/hub dev-pki ../../infra/docker/hub-pki localhost,hub   # dev CA, server cert, job signing key
cd ../../infra/docker
docker compose --profile hub up -d hub                               # listens on :8443
```

Set `HUB_PUBLIC_URL` and `HUB_CA_CERT_FILE` for the backend so the portal's
enrollment command points at the hub and pins its CA. The private keys in
`hub-pki/` are development keys and are git-ignored.

## Backend container

The backend has a production image (`apps/backend/Dockerfile`, multi-stage, runs as
the unprivileged `node` user). Build and run it next to the database:

```bash
docker compose --profile app up -d --build backend
```

Health endpoints:
- `GET /api/v1/health/liveness`: the process is up (used by the image `HEALTHCHECK`).
- `GET /api/v1/health/readiness`: 200 when the database answers and every migration
  is applied (`READY`, or `DEGRADED` if background jobs are down); 503 otherwise and
  during shutdown. On `SIGTERM` the API reports 503 for `SHUTDOWN_DRAIN_SECONDS`
  before it closes, so the load balancer stops sending traffic first.

Production deployment on Render is described in `render.yaml` (migrations run once
per deploy as the pre-deploy command; secrets are set in the dashboard).
