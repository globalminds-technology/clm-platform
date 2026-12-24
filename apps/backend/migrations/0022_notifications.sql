-- 0022_notifications
-- In-app notifications (the bell in the portal header) and reminder tracking for requests that wait for approval.
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind VARCHAR(40) NOT NULL,              -- APPROVAL_NEEDED, APPROVAL_REMINDER, LOW_BALANCE, REQUEST_DECIDED ...
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link_tab VARCHAR(40),                   -- portal tab to open, e.g. 'requests'
  request_id UUID,
  dedupe_key VARCHAR(120),                -- stops the same notice being created twice
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_dedupe ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, read_at, created_at DESC);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON notifications;
CREATE POLICY tenant_isolation_policy ON notifications FOR ALL
  USING (current_setting('app.is_system', true) = 'true'
         OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.is_system', true) = 'true'
         OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Lowest reminder milestone (days left) already sent for a request waiting for approval.
ALTER TABLE certificate_requests ADD COLUMN IF NOT EXISTS last_reminder_days INTEGER;
