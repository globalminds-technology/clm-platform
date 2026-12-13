-- Revocable sign-in sessions.
-- Every access and refresh token carries a session id (sid). The API checks the
-- session, the user and the tenant on each request, so logout, password reset,
-- deactivating a user, changing a role or suspending a tenant take effect at once.
-- Refresh tokens rotate: each refresh issues a new jti; presenting an old one
-- (token reuse) revokes the whole session.

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  app VARCHAR(16) NOT NULL DEFAULT 'tenant',
  refresh_jti UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idle_expires_at TIMESTAMPTZ NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoke_reason VARCHAR(64),
  ip VARCHAR(64),
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active ON auth_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_auth_sessions_tenant ON auth_sessions (tenant_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions (absolute_expires_at);

ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON auth_sessions;
CREATE POLICY tenant_isolation_policy ON auth_sessions FOR ALL
  USING (current_setting('app.is_system', true) = 'true'
         OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.is_system', true) = 'true'
         OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Password reset codes: lock a code after too many wrong guesses.
ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS failed_attempts INT NOT NULL DEFAULT 0;
