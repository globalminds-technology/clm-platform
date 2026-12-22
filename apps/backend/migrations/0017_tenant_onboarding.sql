-- 0017_tenant_onboarding
-- Remembers the tenant portal's first-run guide for each company, so it shows once
-- on any device: {"wizardDoneAt": "...", "checklistHiddenAt": "..."}.
ALTER TABLE tenant_settings ADD COLUMN IF NOT EXISTS onboarding JSONB NOT NULL DEFAULT '{}'::jsonb;
