#!/usr/bin/env node
/**
 * Re-encrypts stored credentials with the current ENCRYPTION_MASTER_KEY.
 *
 * Use after changing the master key:
 *   ENCRYPTION_MASTER_KEY          = new key
 *   ENCRYPTION_MASTER_KEY_PREVIOUS = old key
 *
 *   node --env-file=.env scripts/rotate-encryption-key.js            # dry run
 *   node --env-file=.env scripts/rotate-encryption-key.js --apply    # write changes
 *
 * Connects with DATABASE_URL if set, otherwise POSTGRES_HOST/PORT/USER/PASSWORD/DB.
 * Rows already encrypted with the new key are left alone. Once every row has
 * been rotated, remove ENCRYPTION_MASTER_KEY_PREVIOUS.
 */
const crypto = require('crypto');
const { Client } = require('pg');

const TABLES = ['cloud_accounts', 'ca_integrations'];
const apply = process.argv.includes('--apply');

const deriveKey = k => crypto.createHash('sha256').update(k).digest();

function decrypt(ciphertext, ivHex, tagHex, key) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  d.setAuthTag(Buffer.from(tagHex, 'hex'));
  return d.update(ciphertext, 'hex', 'utf8') + d.final('utf8');
}

function encrypt(plaintext, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = c.update(plaintext, 'utf8', 'hex') + c.final('hex');
  return { ciphertext, iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex') };
}

async function main() {
  const current = process.env.ENCRYPTION_MASTER_KEY;
  const previous = process.env.ENCRYPTION_MASTER_KEY_PREVIOUS;
  if (!current || current.length < 32) throw new Error('ENCRYPTION_MASTER_KEY must be set (>= 32 chars)');
  if (!previous) throw new Error('ENCRYPTION_MASTER_KEY_PREVIOUS must be set to the old key');
  const newKey = deriveKey(current);
  const oldKey = deriveKey(previous);

  const client = process.env.DATABASE_URL
    ? new Client({ connectionString: process.env.DATABASE_URL })
    : new Client({
        host: process.env.POSTGRES_HOST || '127.0.0.1',
        port: Number(process.env.POSTGRES_PORT || 5432),
        user: process.env.POSTGRES_USER,
        password: process.env.POSTGRES_PASSWORD,
        database: process.env.POSTGRES_DB,
      });
  await client.connect();
  console.log(`${apply ? 'APPLY' : 'DRY RUN'} against ${process.env.DATABASE_URL ? 'DATABASE_URL' : process.env.POSTGRES_HOST + '/' + process.env.POSTGRES_DB}`);

  let failed = 0;
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.is_system', 'true', true)");
    for (const table of TABLES) {
      const exists = await client.query('SELECT to_regclass($1) AS t', [table]);
      if (!exists.rows[0].t) { console.log(`${table}: table not found, skipped`); continue; }
      const rows = (await client.query(
        `SELECT id, encrypted_credentials, encryption_iv, encryption_tag FROM ${table}`,
      )).rows;
      let rotated = 0, alreadyNew = 0;
      for (const r of rows) {
        try {
          decrypt(r.encrypted_credentials, r.encryption_iv, r.encryption_tag, newKey);
          alreadyNew++;
          continue;
        } catch { /* not yet on the new key */ }
        let plaintext;
        try {
          plaintext = decrypt(r.encrypted_credentials, r.encryption_iv, r.encryption_tag, oldKey);
        } catch {
          failed++;
          console.error(`${table} ${r.id}: cannot decrypt with current or previous key`);
          continue;
        }
        const e = encrypt(plaintext, newKey);
        if (apply) {
          await client.query(
            `UPDATE ${table} SET encrypted_credentials = $1, encryption_iv = $2, encryption_tag = $3 WHERE id = $4`,
            [e.ciphertext, e.iv, e.tag, r.id],
          );
        }
        rotated++;
      }
      console.log(`${table}: ${rows.length} rows, ${rotated} ${apply ? 'rotated' : 'to rotate'}, ${alreadyNew} already on new key`);
    }
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
  if (failed) {
    console.error(`${failed} row(s) could not be decrypted.`);
    process.exit(2);
  }
}

main().catch(err => { console.error(err.message); process.exit(1); });
