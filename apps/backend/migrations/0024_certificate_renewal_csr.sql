-- 0024_certificate_renewal_csr
-- For a certificate without a substation, the owner keeps the private key and gives us a CSR.
-- Every renewal signs this same CSR, so the renewed certificate always fits the owner's key.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS renewal_csr TEXT;
