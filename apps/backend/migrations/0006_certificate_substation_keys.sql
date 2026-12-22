-- 0006_certificate_substation_keys
-- A certificate whose key was generated on a substation (GENERATE_CSR) records
-- where that key lives. The key itself never leaves the substation; deploy jobs
-- reference it by (key_gateway_id, key_id).
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS key_gateway_id UUID REFERENCES gateways (id) ON DELETE SET NULL;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS key_id VARCHAR(128);
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS csr_pem TEXT;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS last_deployed_at TIMESTAMPTZ;
