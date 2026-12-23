-- 0021_placement_web_server
-- What the substation reported after installing a certificate: whether the HTTPS check passed,
-- why not (if it did not), and what it did to the web-server config. Shown in the request progress view.
ALTER TABLE certificate_placements ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE certificate_placements ADD COLUMN IF NOT EXISTS verify_note TEXT;
ALTER TABLE certificate_placements ADD COLUMN IF NOT EXISTS web_server_note TEXT;
