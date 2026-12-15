-- 0004_certificate_details_nullable
-- A certificate that has been requested but not yet issued (or a monitored record
-- whose details are unknown) has no serial, fingerprint or validity dates.
-- Previously the code invented random values; now these columns stay NULL until
-- real certificate material is issued or imported.
ALTER TABLE certificates ALTER COLUMN serial_number DROP NOT NULL;
ALTER TABLE certificates ALTER COLUMN fingerprint_sha256 DROP NOT NULL;
ALTER TABLE certificates ALTER COLUMN not_before DROP NOT NULL;
ALTER TABLE certificates ALTER COLUMN not_after DROP NOT NULL;
