import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertProductionSafe, corsOrigins, productionUrlProblems, trustProxySetting } from '../../src/shared/config/http';
import { databaseSsl, isLocalDatabase, poolTarget, stripSslParams } from '../../src/shared/database/ssl';

const getter = (o: Record<string, string>) => (k: string) => o[k];

test('CORS: exact origins only, required in production', () => {
  assert.deepEqual(corsOrigins({ CORS_ORIGINS: 'https://app.example.com/, https://admin.example.com' }), ['https://app.example.com', 'https://admin.example.com']);
  assert.throws(() => corsOrigins({ CORS_ORIGINS: '*' }), /wildcard/);
  assert.throws(() => corsOrigins({ CORS_ORIGINS: 'true' }), /wildcard/);
  assert.throws(() => corsOrigins({ NODE_ENV: 'production' }), /set CORS_ORIGINS/);
  assert.ok(corsOrigins({}).includes('http://localhost:3000'), 'dev defaults outside production');
});

const PROD = { NODE_ENV: 'production', API_URL: 'https://api.example.com/api/v1', PORTAL_URL: 'https://app.example.com' };

test('rate limits cannot be switched off in production', () => {
  assert.throws(() => assertProductionSafe({ ...PROD, RATE_LIMIT_DISABLED: 'true' }), /RATE_LIMIT_DISABLED/);
  assert.doesNotThrow(() => assertProductionSafe({ NODE_ENV: 'test', RATE_LIMIT_DISABLED: 'true' }));
  assert.doesNotThrow(() => assertProductionSafe(PROD));
});

test('production refuses missing, http or localhost public URLs', () => {
  assert.throws(() => assertProductionSafe({ NODE_ENV: 'production' }), /API_URL must be set.*PORTAL_URL must be set/);
  assert.throws(() => assertProductionSafe({ ...PROD, API_URL: 'http://api.example.com/api/v1' }), /API_URL must use https/);
  assert.throws(() => assertProductionSafe({ ...PROD, PORTAL_URL: 'https://localhost:3000' }), /PORTAL_URL must not point at localhost/);
  assert.doesNotThrow(() => assertProductionSafe({ NODE_ENV: 'development' }), 'development keeps its localhost defaults');
});

test('production SSO: optional, but complete once configured', () => {
  assert.deepEqual(productionUrlProblems(PROD), [], 'no Keycloak client: SSO off, nothing required');
  const secret = 'x'.repeat(40);
  const sso = { ...PROD, KEYCLOAK_ADMIN_CLIENT_ID: 'clm-backend', KEYCLOAK_ADMIN_CLIENT_SECRET: secret };
  assert.match(productionUrlProblems(sso).join(), /KEYCLOAK_URL must be set/);
  assert.match(productionUrlProblems({ ...sso, KEYCLOAK_URL: 'http://localhost:8085' }).join(), /KEYCLOAK_URL must not point at localhost/);
  assert.match(productionUrlProblems({ ...sso, KEYCLOAK_URL: 'http://keycloak:8080' }).join(), /KEYCLOAK_PUBLIC_URL must use https/, 'browsers need https');
  assert.deepEqual(productionUrlProblems({ ...sso, KEYCLOAK_URL: 'http://keycloak:8080', KEYCLOAK_PUBLIC_URL: 'https://id.example.com' }), [], 'internal http + public https is fine');
  assert.deepEqual(productionUrlProblems({ ...sso, KEYCLOAK_URL: 'https://id.example.com' }), []);
  assert.match(productionUrlProblems({ ...PROD, KEYCLOAK_ADMIN_CLIENT_ID: 'clm-backend', KEYCLOAK_URL: 'https://id.example.com' }).join(), /must be set together/);
  assert.match(productionUrlProblems({ ...sso, KEYCLOAK_ADMIN_CLIENT_SECRET: 'short', KEYCLOAK_URL: 'https://id.example.com' }).join(), /at least 32/);
});

test('trust proxy: off by default, hop count or CIDR list when set', () => {
  assert.equal(trustProxySetting(undefined), false);
  assert.equal(trustProxySetting('false'), false);
  assert.equal(trustProxySetting('true'), true);
  assert.equal(trustProxySetting('2'), 2);
  assert.equal(trustProxySetting('10.0.0.0/8'), '10.0.0.0/8');
});

test('database TLS: verified for remote hosts, plain for local', () => {
  assert.equal(isLocalDatabase('postgres://u:p@127.0.0.1:5432/db'), true);
  assert.equal(isLocalDatabase('postgres://u:p@localhost/db'), true);
  assert.equal(isLocalDatabase('postgres://u:p@ep-x.neon.tech/db'), false);

  assert.deepEqual(poolTarget('postgres://u:p@localhost/db', getter({})), { connectionString: 'postgres://u:p@localhost/db' });
  const remote = poolTarget('postgres://u:p@db.example.com/db?sslmode=require&application_name=clm', getter({}));
  assert.equal(remote.ssl?.rejectUnauthorized, true);
  assert.ok(!remote.connectionString.includes('sslmode'), 'URL ssl params cannot override verification');
  assert.ok(remote.connectionString.includes('application_name=clm'));
});

test('database TLS: turning verification off is refused in production', () => {
  assert.throws(() => databaseSsl(getter({ DATABASE_SSL_REJECT_UNAUTHORIZED: 'false', NODE_ENV: 'production' })), /not allowed in production/);
  assert.equal(databaseSsl(getter({ DATABASE_SSL_CA: '-----BEGIN CERTIFICATE-----\\nX' })).ca, '-----BEGIN CERTIFICATE-----\nX');
  assert.equal(stripSslParams('not a url'), 'not a url');
});
