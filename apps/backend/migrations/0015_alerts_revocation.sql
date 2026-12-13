-- Expiry alerts that follow the tenant's settings, and revocation that is published.
--
-- Expiry alerts are sent at milestones (the tenant's threshold, then 14, 7, 3 and 1
-- days). expiry_alert_level is the last milestone alerted for the certificate's
-- current expiry (expiry_alert_not_after); a renewal changes not_after and so
-- starts the milestones again.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS expiry_alert_not_after TIMESTAMPTZ;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS expiry_alert_level INT;

-- Outcome of revoking at the issuing CA:
--   PUBLISHED        internal CA: on the CRL and answered as revoked by OCSP
--   ACTION_REQUIRED  public CA: the tenant must revoke in the CA's own console
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS ca_revocation_status VARCHAR(32);
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS ca_revocation_detail TEXT;

-- Public, unguessable id used in CRL and OCSP URLs instead of the tenant id.
ALTER TABLE internal_cas ADD COLUMN IF NOT EXISTS public_id VARCHAR(32);
UPDATE internal_cas SET public_id = encode(gen_random_bytes(12), 'hex') WHERE public_id IS NULL;
ALTER TABLE internal_cas ALTER COLUMN public_id SET DEFAULT encode(gen_random_bytes(12), 'hex');
ALTER TABLE internal_cas ALTER COLUMN public_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS internal_cas_public_id_idx ON internal_cas (public_id);

-- Revocation lookups by serial (OCSP).
CREATE INDEX IF NOT EXISTS certificates_tenant_serial_idx ON certificates (tenant_id, serial_number);
