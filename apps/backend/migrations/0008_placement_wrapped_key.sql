-- 0008_placement_wrapped_key
-- Manual import: the private key is encrypted for the placement's substation (X25519 KEK)
-- at upload time. Only that substation can decrypt it; the plaintext is never stored.
ALTER TABLE certificate_placements ADD COLUMN IF NOT EXISTS wrapped_key JSONB;
ALTER TABLE certificate_placements ADD COLUMN IF NOT EXISTS pending_key_id VARCHAR(128);
