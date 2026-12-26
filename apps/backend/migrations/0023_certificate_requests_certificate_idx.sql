-- 0023_certificate_requests_certificate_idx
-- The certificate list looks up each certificate's last request to show its coverage level.
CREATE INDEX IF NOT EXISTS idx_cert_requests_certificate ON certificate_requests (certificate_id, created_at DESC);
