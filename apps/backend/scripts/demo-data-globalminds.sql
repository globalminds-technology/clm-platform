-- Demo data for GlobalMinds-Tech (the company of globalminds.learn@gmail.com).
-- Run in the Neon SQL editor. Safe to run twice (nothing is added a second time).
--
-- Needs the 7 demo users from demo-users.sql (admin2, manager, creator1/2, approver1/2, auditor).
-- Every demo row uses a name ending in .demo.gmtech.test, so it is easy to find and remove (see the end).
--
-- The "ready to deploy" demo items have NO real certificate attached, so pressing Apply on them
-- does nothing to your real server.
BEGIN;
SELECT set_config('app.is_system', 'true', true);

CREATE TEMP TABLE _ctx ON COMMIT DROP AS
SELECT tenant_id AS t,
       (SELECT g.id FROM gateways g WHERE g.tenant_id = u.tenant_id ORDER BY g.created_at LIMIT 1) AS g
  FROM users u WHERE LOWER(u.email) = 'globalminds.learn@gmail.com' LIMIT 1;

-- must show exactly 1 row; if it shows 0, stop and tell Claude
SELECT t AS tenant, g AS gateway FROM _ctx;

CREATE TEMP TABLE _u ON COMMIT DROP AS
SELECT split_part(email::text, '@', 1) AS who, id FROM users
 WHERE tenant_id = (SELECT t FROM _ctx) AND email::text LIKE '%@globalminds-tech.test';

-- ---------------------------------------------------------------- products, approvers, domains
INSERT INTO products (id, tenant_id, name, description, budget_cents, budget_period, approvals_required, auto_approve_renewals)
SELECT md5('gm-demo:product:web')::uuid, t, 'Web Platform (demo)', 'Public websites. One approval is enough.', 500000, 'YEAR', 1, true FROM _ctx
UNION ALL
SELECT md5('gm-demo:product:pay')::uuid, t, 'Payments (demo)', 'Payment systems. Two approvals are needed.', 1000000, 'YEAR', 2, true FROM _ctx
ON CONFLICT DO NOTHING;

INSERT INTO product_members (tenant_id, product_id, user_id, role)
SELECT c.t, md5('gm-demo:product:web')::uuid, u.id, m.role
  FROM _ctx c JOIN (VALUES ('manager', 'OWNER'), ('approver1', 'APPROVER'), ('approver2', 'APPROVER')) AS m(who, role) ON true
  JOIN _u u ON u.who = m.who
UNION ALL
SELECT c.t, md5('gm-demo:product:pay')::uuid, u.id, m.role
  FROM _ctx c JOIN (VALUES ('manager', 'OWNER'), ('approver1', 'APPROVER'), ('approver2', 'APPROVER')) AS m(who, role) ON true
  JOIN _u u ON u.who = m.who
ON CONFLICT DO NOTHING;

INSERT INTO domain_entries (tenant_id, name, product_id, status, auto_created)
SELECT t, 'demo.gmtech.test', md5('gm-demo:product:web')::uuid, 'ASSIGNED', false FROM _ctx
UNION ALL
SELECT t, 'pay.demo.gmtech.test', md5('gm-demo:product:pay')::uuid, 'ASSIGNED', false FROM _ctx
UNION ALL
SELECT t, 'checkout.demo.gmtech.test', md5('gm-demo:product:pay')::uuid, 'ASSIGNED', false FROM _ctx
UNION ALL
SELECT t, 'ledger.demo.gmtech.test', md5('gm-demo:product:pay')::uuid, 'ASSIGNED', false FROM _ctx
UNION ALL
SELECT t, 'unassigned.demo.gmtech.test', NULL, 'UNASSIGNED', true FROM _ctx
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- certificates, by time left
-- 3 expire within 7 days, 3 in 8-30, 3 in 31-90, 3 after 90 days
INSERT INTO certificates (id, tenant_id, domain, sans, status, key_algorithm, tracking_mode, issuer, serial_number, fingerprint_sha256,
                          not_before, not_after, auto_renew, renew_before_days, product_id, purchased_from, issued_by)
SELECT md5('gm-demo:cert:' || v.k)::uuid, c.t, v.domain || '.demo.gmtech.test', ARRAY[v.domain || '.demo.gmtech.test'],
       'ACTIVE', v.alg, v.mode, v.issuer,
       upper(substr(md5(v.domain), 1, 16)), md5(v.domain) || md5(v.domain || 'x'),
       NOW() + (v.days || ' days')::interval - interval '90 days', NOW() + (v.days || ' days')::interval,
       v.auto, 30,
       CASE v.prod WHEN 'web' THEN md5('gm-demo:product:web')::uuid WHEN 'pay' THEN md5('gm-demo:product:pay')::uuid END,
       v.src, v.issuer
  FROM _ctx c
 CROSS JOIN (VALUES
   ('c01', 'portal',   2, 'ECDSA_P256', 'MANAGED_GATEWAY', 'Let''s Encrypt', true,  'web', 'LETS_ENCRYPT'),
   ('c02', 'api',      5, 'ECDSA_P256', 'MANAGED_GATEWAY', 'Let''s Encrypt', true,  'web', 'LETS_ENCRYPT'),
   ('c03', 'pay',      6, 'RSA_2048',   'MANAGED_GATEWAY', 'Let''s Encrypt', true,  'pay', 'LETS_ENCRYPT'),
   ('c04', 'shop',    10, 'RSA_2048',   'MONITORED',       'DigiCert',       false, NULL,  NULL),
   ('c05', 'mail',    18, 'ECDSA_P256', 'MANAGED_GATEWAY', 'Let''s Encrypt', true,  'web', 'LETS_ENCRYPT'),
   ('c06', 'vpn',     27, 'RSA_2048',   'PRIVATE_PKI',     'GlobalMinds Internal CA', true, NULL, NULL),
   ('c07', 'docs',    45, 'ECDSA_P256', 'MANAGED_GATEWAY', 'Let''s Encrypt', true,  'web', 'LETS_ENCRYPT'),
   ('c08', 'status',  60, 'RSA_2048',   'MONITORED',       'Sectigo',        false, NULL,  NULL),
   ('c09', 'ledger',  85, 'RSA_2048',   'MANAGED_CLOUD',   'Amazon',         true,  'pay', 'AWS_ACM'),
   ('c10', 'www',    120, 'ECDSA_P256', 'MANAGED_GATEWAY', 'Let''s Encrypt', true,  'web', 'LETS_ENCRYPT'),
   ('c11', 'cdn',    200, 'RSA_2048',   'MANAGED_CLOUD',   'Amazon',         true,  NULL,  'AWS_ACM'),
   ('c12', 'intranet', 340, 'RSA_2048', 'PRIVATE_PKI',     'GlobalMinds Internal CA', true, NULL, NULL)
 ) AS v(k, domain, days, alg, mode, issuer, auto, prod, src)
ON CONFLICT DO NOTHING;

-- the gateway-managed ones are installed on the substation
INSERT INTO certificate_placements (id, tenant_id, certificate_id, label, gateway_id, profile, overrides, key_id, fingerprint_sha256,
                                    not_after, deployed_fingerprint, status, deployed_at)
SELECT md5('gm-demo:placement:' || ce.id)::uuid, ce.tenant_id, ce.id, 'WEB', c.g, 'NGINX',
       jsonb_build_object('certPath', '/etc/nginx/ssl/' || ce.domain || '.crt', 'keyPath', '/etc/nginx/ssl/' || ce.domain || '.key'),
       'demo-' || substr(ce.fingerprint_sha256, 1, 12), ce.fingerprint_sha256, ce.not_after, ce.fingerprint_sha256, 'DEPLOYED',
       ce.not_after - interval '60 days'
  FROM certificates ce CROSS JOIN _ctx c
 WHERE ce.tenant_id = c.t AND ce.domain LIKE '%.demo.gmtech.test' AND ce.tracking_mode = 'MANAGED_GATEWAY' AND ce.fingerprint_sha256 IS NOT NULL
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- requests that fill the approval flow
-- certificate rows behind the requests (waiting, issued or failed)
INSERT INTO certificates (id, tenant_id, domain, sans, status, key_algorithm, tracking_mode, issuer, not_before, not_after, auto_renew, product_id)
SELECT md5('gm-demo:rcert:' || v.k)::uuid, c.t, v.domain || '.demo.gmtech.test', ARRAY[]::text[], v.cstatus, 'ECDSA_P256', 'MANAGED_GATEWAY',
       CASE WHEN v.cstatus = 'PENDING_APPROVAL' THEN 'Pending issuance' ELSE 'GlobalMinds Internal CA' END,
       CASE WHEN v.issued THEN NOW() - interval '1 day' END, CASE WHEN v.issued THEN NOW() + interval '89 days' END,
       true,
       CASE v.prod WHEN 'web' THEN md5('gm-demo:product:web')::uuid WHEN 'pay' THEN md5('gm-demo:product:pay')::uuid END
  FROM _ctx c
 CROSS JOIN (VALUES
   ('r01', 'new-site',  'PENDING_APPROVAL',   false, 'web'),
   ('r02', 'checkout',  'PENDING_APPROVAL',   false, 'pay'),
   ('r03', 'blog',      'PENDING_DEPLOYMENT', true,  'web'),
   ('r04', 'careers',   'PENDING_DEPLOYMENT', true,  'web'),
   ('r05', 'help',      'ACTIVE',             true,  'web'),
   ('r06', 'beta',      'PENDING_APPROVAL',   false, 'web'),
   ('r07', 'legacy',    'PENDING_APPROVAL',   false, 'web')
 ) AS v(k, domain, cstatus, issued, prod)
ON CONFLICT DO NOTHING;

INSERT INTO certificate_requests (id, tenant_id, certificate_id, request_type, cert_type, common_name, sans, key_algorithm, issuer, product_id, status,
                                  approvals_required, policy_result, estimated_cost_cents, apply_mode, justification, requested_by, requested_by_email,
                                  error_message, decided_at, created_at, updated_at)
SELECT md5('gm-demo:req:' || v.k)::uuid, c.t,
       CASE WHEN v.cert LIKE 'c%' THEN md5('gm-demo:cert:' || v.cert)::uuid ELSE md5('gm-demo:rcert:' || v.cert)::uuid END,
       v.rtype, 'SINGLE', v.domain || '.demo.gmtech.test', ARRAY[]::text[], 'ECDSA_P256', 'INTERNAL',
       CASE v.prod WHEN 'web' THEN md5('gm-demo:product:web')::uuid WHEN 'pay' THEN md5('gm-demo:product:pay')::uuid END,
       v.status, v.need, '{"passed": true, "checks": []}'::jsonb, v.cost, v.mode, v.why,
       (SELECT id FROM _u WHERE who = v.by), CASE WHEN v.by = 'system' THEN 'system' ELSE v.by || '@globalminds-tech.test' END,
       v.err,
       CASE WHEN v.status IN ('ISSUED', 'REJECTED', 'FAILED') THEN NOW() - (v.age || ' hours')::interval + interval '1 hour' END,
       NOW() - (v.age || ' hours')::interval, NOW() - (v.age || ' hours')::interval
  FROM _ctx c
 CROSS JOIN (VALUES
   ('r01', 'r01', 'new-site', 'NEW',     'PENDING_APPROVAL', 1, 0,     'MANUAL', 'web', 'creator1', 'Launch of the new marketing site',            NULL::text, 3),
   ('r02', 'r02', 'checkout', 'NEW',     'PENDING_APPROVAL', 2, 0,     'MANUAL', 'pay', 'creator2', 'New checkout page. Needs two approvals.',     NULL, 20),
   ('r03', 'r03', 'blog',     'NEW',     'ISSUED',           1, 0,     'MANUAL', 'web', 'creator1', 'Company blog',                                NULL, 30),
   ('r04', 'r04', 'careers',  'NEW',     'ISSUED',           1, 0,     'MANUAL', 'web', 'creator2', 'Careers page',                                NULL, 26),
   ('r05', 'r05', 'help',     'NEW',     'ISSUED',           1, 0,     'AUTO',   'web', 'creator1', 'Help centre, installed automatically',        NULL, 72),
   ('r06', 'r06', 'beta',     'NEW',     'REJECTED',         1, 0,     'MANUAL', 'web', 'creator2', 'Beta site',                                   NULL, 48),
   ('r07', 'r07', 'legacy',   'NEW',     'FAILED',           1, 0,     'AUTO',   'web', 'creator1', 'Legacy portal',                               'DNS validation timed out after 10 minutes', 96),
   ('r08', 'c03', 'pay',      'RENEWAL', 'PENDING_APPROVAL', 2, 14900, 'MANUAL', 'pay', 'system',   'Renewal (expiry window). Paid, so a person must approve.', NULL, 6)
 ) AS v(k, cert, domain, rtype, status, need, cost, mode, prod, by, why, err, age)
ON CONFLICT DO NOTHING;

-- a name nobody owns yet: the admin assigns it to a product
INSERT INTO certificate_requests (id, tenant_id, request_type, cert_type, common_name, sans, key_algorithm, issuer, status, approvals_required, policy_result,
                                  estimated_cost_cents, apply_mode, justification, requested_by, requested_by_email, created_at, updated_at)
SELECT md5('gm-demo:req:r09')::uuid, c.t, 'NEW', 'SINGLE', 'unassigned.demo.gmtech.test', ARRAY[]::text[], 'ECDSA_P256', 'INTERNAL', 'PENDING_ASSIGNMENT', 1,
       '{"passed": true, "checks": []}'::jsonb, 0, 'MANUAL', 'New name. No product owns it yet.',
       (SELECT id FROM _u WHERE who = 'creator1'), 'creator1@globalminds-tech.test', NOW() - interval '2 hours', NOW() - interval '2 hours'
  FROM _ctx c
ON CONFLICT DO NOTHING;

-- who approved what
INSERT INTO certificate_request_approvals (tenant_id, request_id, approver_id, approver_email, decision, comment, created_at)
SELECT c.t, md5('gm-demo:req:' || v.k)::uuid, u.id, u.who || '@globalminds-tech.test', v.decision, v.comment, NOW() - (v.age || ' hours')::interval
  FROM _ctx c
 CROSS JOIN (VALUES
   ('r02', 'approver1', 'APPROVE', 'First approval. Waiting for the second approver.', 12),
   ('r03', 'approver1', 'APPROVE', 'OK', 29),
   ('r04', 'approver2', 'APPROVE', 'OK', 25),
   ('r05', 'approver1', 'APPROVE', 'OK', 71),
   ('r06', 'approver2', 'REJECT',  'Use the existing wildcard certificate instead.', 47),
   ('r07', 'approver1', 'APPROVE', 'OK', 95)
 ) AS v(k, who, decision, comment, age)
 JOIN _u u ON u.who = v.who
ON CONFLICT DO NOTHING;

-- the two issued, waiting for the Cert Manager to deploy (no certificate file attached: Apply is harmless)
INSERT INTO certificate_placements (id, tenant_id, certificate_id, label, gateway_id, profile, overrides, status)
SELECT md5('gm-demo:rplacement:' || v.k)::uuid, c.t, md5('gm-demo:rcert:' || v.k)::uuid, 'WEB', c.g, 'NGINX', '{}'::jsonb, v.pstatus
  FROM _ctx c
 CROSS JOIN (VALUES ('r03', 'AWAITING_APPLY'), ('r04', 'AWAITING_APPLY'), ('r01', 'PENDING'), ('r02', 'PENDING')) AS v(k, pstatus)
ON CONFLICT DO NOTHING;

-- the automatic one, already deployed and checked over HTTPS
INSERT INTO certificate_placements (id, tenant_id, certificate_id, label, gateway_id, profile, overrides, status, deployed_at, fingerprint_sha256, deployed_fingerprint, not_after)
SELECT md5('gm-demo:rplacement:r05')::uuid, c.t, md5('gm-demo:rcert:r05')::uuid, 'WEB', c.g, 'NGINX', '{}'::jsonb, 'DEPLOYED', NOW() - interval '70 hours',
       md5('help') || md5('helpx'), md5('help') || md5('helpx'), NOW() + interval '89 days'
  FROM _ctx c
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- bell notifications for each role
INSERT INTO notifications (tenant_id, user_id, kind, title, body, link_tab, request_id, dedupe_key, read_at, created_at)
SELECT c.t, u.id, v.kind, v.title, v.body, 'requests', md5('gm-demo:req:' || v.k)::uuid, 'demo:' || v.k || ':' || v.kind || ':' || v.who,
       CASE WHEN v.is_read THEN NOW() END, NOW() - (v.age || ' hours')::interval
  FROM _ctx c
 CROSS JOIN (VALUES
   ('r01', 'approver1', 'APPROVAL_NEEDED',   'Approval needed: certificate request for new-site.demo.gmtech.test', 'Estimated cost: free. Nothing is ordered until you approve.', false, 3),
   ('r01', 'approver2', 'APPROVAL_NEEDED',   'Approval needed: certificate request for new-site.demo.gmtech.test', 'Estimated cost: free. Nothing is ordered until you approve.', false, 3),
   ('r02', 'approver2', 'APPROVAL_NEEDED',   'Approval needed: certificate request for checkout.demo.gmtech.test', 'Needs two approvals. One is done.', false, 12),
   ('r08', 'approver1', 'APPROVAL_REMINDER', 'Reminder: renewal for pay.demo.gmtech.test still needs approval (6 days left)', 'Estimated cost: $149.00. Nothing is ordered until you approve.', false, 2),
   ('r08', 'approver2', 'APPROVAL_REMINDER', 'Reminder: renewal for pay.demo.gmtech.test still needs approval (6 days left)', 'Estimated cost: $149.00. Nothing is ordered until you approve.', false, 2),
   ('r03', 'manager',   'READY_TO_DEPLOY',   'Ready to deploy: blog.demo.gmtech.test', 'Approved and issued. Open Requests, Ready to deploy, and press Apply.', false, 28),
   ('r04', 'manager',   'READY_TO_DEPLOY',   'Ready to deploy: careers.demo.gmtech.test', 'Approved and issued. Open Requests, Ready to deploy, and press Apply.', false, 24),
   ('r03', 'creator1',  'REQUEST_DECIDED',   'Approved: blog.demo.gmtech.test', 'CertFlow is ordering it now. When it is issued, a Cert Manager will be asked to deploy it.', true, 30),
   ('r06', 'creator2',  'REQUEST_DECIDED',   'Rejected: beta.demo.gmtech.test', 'Reason: Use the existing wildcard certificate instead.', false, 47),
   ('r09', 'admin2',    'APPROVAL_NEEDED',   'Approval needed: certificate request for unassigned.demo.gmtech.test', 'No product owns this name yet. Assign it to a product.', false, 2)
 ) AS v(k, who, kind, title, body, is_read, age)
 JOIN _u u ON u.who = v.who
ON CONFLICT DO NOTHING;

-- check: how many demo rows are there now
SELECT (SELECT COUNT(*) FROM certificates WHERE tenant_id = (SELECT t FROM _ctx) AND domain LIKE '%.demo.gmtech.test') AS certificates,
       (SELECT COUNT(*) FROM certificate_requests WHERE tenant_id = (SELECT t FROM _ctx) AND common_name LIKE '%.demo.gmtech.test') AS requests,
       (SELECT COUNT(*) FROM notifications WHERE tenant_id = (SELECT t FROM _ctx) AND dedupe_key LIKE 'demo:%') AS notifications;

COMMIT;

-- ---------------------------------------------------------------- REMOVE ALL DEMO DATA (run separately when you are done)
-- BEGIN;
-- SELECT set_config('app.is_system', 'true', true);
-- DELETE FROM notifications WHERE dedupe_key LIKE 'demo:%';
-- DELETE FROM certificate_requests WHERE common_name LIKE '%.demo.gmtech.test';
-- DELETE FROM certificates WHERE domain LIKE '%.demo.gmtech.test';
-- DELETE FROM domain_entries WHERE name LIKE '%demo.gmtech.test';
-- DELETE FROM products WHERE name IN ('Web Platform (demo)', 'Payments (demo)');
-- COMMIT;
