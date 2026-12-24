-- Demo users for the same company as Kumar (globalminds.learn@gmail.com). Safe to run twice.
BEGIN;
SELECT set_config('app.is_system', 'true', true);

-- must show exactly 1 row; if it shows 0, Kumar's email is different: tell Claude
SELECT tenant_id, email, role FROM users WHERE LOWER(email) = 'globalminds.learn@gmail.com';

INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, role, status)
SELECT k.tenant_id, v.email, '$argon2id$v=19$m=65536,t=3,p=4$F6qBs94+D0BFd0V28M7ruQ$5VR/GDQjm3TfNasnzY+7GaliTlDtEvnXy/pbuzsCgDM', v.first_name, 'Test', v.role, 'ACTIVE'
  FROM (SELECT tenant_id FROM users WHERE LOWER(email) = 'globalminds.learn@gmail.com' LIMIT 1) k
 CROSS JOIN (VALUES
  ('admin2@globalminds-tech.test', 'Admin', 'TENANT_ADMIN'),
  ('manager@globalminds-tech.test', 'Manager', 'CERT_MANAGER'),
  ('creator1@globalminds-tech.test', 'Creator1', 'CERT_CREATOR'),
  ('creator2@globalminds-tech.test', 'Creator2', 'CERT_CREATOR'),
  ('approver1@globalminds-tech.test', 'Approver1', 'APPROVER'),
  ('approver2@globalminds-tech.test', 'Approver2', 'APPROVER'),
  ('auditor@globalminds-tech.test', 'Auditor', 'AUDITOR')
 ) AS v(email, first_name, role)
ON CONFLICT (tenant_id, email) DO NOTHING;

SELECT u.email, u.role, u.status, t.name AS company FROM users u JOIN tenants t ON t.id = u.tenant_id
 WHERE u.email LIKE '%@globalminds-tech.test' ORDER BY u.role, u.email;
COMMIT;
