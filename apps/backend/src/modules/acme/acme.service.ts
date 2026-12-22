import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import * as http from 'http';
import * as https from 'https';
import * as x509 from '@peculiar/x509';
import { AuditActorType, AuditAction } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { CryptoService } from '../../shared/crypto/crypto.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { InternalCaService } from '../certificates/internal-ca.service';
import { DnsService } from '../issuance/dns/dns.service';
import { IssuerOrdersService, type IssuedCertificate } from '../issuance/issuer-orders.service';
import { isValidDnsName } from '../workflow/names';
import { AcmeProblem, b64u, fromB64u, jwkThumbprint, parseJws, publicJwk, verifyEab, verifyJws, type JwsHeader } from './acme-jws';
import { hasCertificateRoom } from '../../shared/tenancy/quota';

x509.cryptoProvider.set(crypto.webcrypto as any);

const ORDER_TTL_MS = 7 * 86_400_000;
const NONCE_TTL_MS = 60 * 60_000;

export interface AcmeReply {
  status: number;
  body?: unknown;
  /** raw text body (certificate chain) */
  text?: string;
  contentType?: string;
  headers?: Record<string, string>;
}

interface Verified {
  header: JwsHeader;
  payload: any;
  postAsGet: boolean;
  account?: any;
  jwk?: crypto.JsonWebKey;
}

/**
 * RFC 8555 ACME server. Accounts must be bound to an External Account Binding key that an
 * admin created for a product, so cert-manager / certbot / load balancers get certificates
 * only for the names that product owns (or the key's explicit allow-list), issued by the
 * key's issuer (internal CA by default) with the key's maximum validity.
 */
@Injectable()
export class AcmeService implements OnModuleInit {
  private readonly logger = new Logger(AcmeService.name);
  private readonly http01Target: string | null;

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly cryptoService: CryptoService,
    private readonly jobs: JobsService,
    private readonly auditLogs: AuditLogsService,
    private readonly internalCa: InternalCaService,
    private readonly issuerOrders: IssuerOrdersService,
  ) {
    const t = process.env.ACME_HTTP01_TARGET?.trim();
    if (t && process.env.NODE_ENV === 'production') {
      this.logger.error('ACME_HTTP01_TARGET is ignored in production');
      this.http01Target = null;
    } else this.http01Target = t || null;
  }

  onModuleInit() {
    this.jobs.register({
      name: 'acme-housekeeping',
      cron: '*/15 * * * *',
      retryLimit: 0,
      handler: async () => {
        await this.tenantContext.withSystemContext(async c => {
          await c.query(`DELETE FROM acme_nonces WHERE expires_at < NOW()`);
          await c.query(`UPDATE acme_orders SET status = 'invalid', updated_at = NOW() WHERE status IN ('pending', 'ready') AND expires_at < NOW()`);
        });
      },
    });
    this.issuerOrders.onIssued(async e => {
      if (e.placementId) return;
      const order = await this.tenantContext.withTenantContext(e.tenantId, async c =>
        (await c.query(`SELECT id FROM acme_orders WHERE certificate_id = $1 AND status = 'processing'`, [e.certificateId])).rows[0],
      );
      if (order) await this.completeOrder(e.tenantId, order.id, e.certificateId, e.cert);
    });
    this.issuerOrders.onFailed(async e => {
      if (e.placementId) return;
      await this.tenantContext.withTenantContext(e.tenantId, c =>
        c.query(`UPDATE acme_orders SET status = 'invalid', error = $2, updated_at = NOW() WHERE certificate_id = $1 AND status = 'processing'`, [
          e.certificateId,
          JSON.stringify(new AcmeProblem('serverInternal', `Issuance failed: ${e.error}`, 500).toJSON()),
        ]),
      );
    });
  }

  // ------------------------------------------------------------------ directory & nonces
  directory(base: string) {
    return {
      newNonce: `${base}/new-nonce`,
      newAccount: `${base}/new-account`,
      newOrder: `${base}/new-order`,
      revokeCert: `${base}/revoke-cert`,
      meta: {
        externalAccountRequired: true,
        website: process.env.PUBLIC_APP_URL || undefined,
        caaIdentities: (process.env.ACME_CAA_IDENTITIES || '').split(',').map(s => s.trim()).filter(Boolean),
      },
    };
  }

  async newNonce(): Promise<string> {
    const nonce = b64u(crypto.randomBytes(18));
    await this.tenantContext.withSystemContext(c => c.query(`INSERT INTO acme_nonces (nonce, expires_at) VALUES ($1, $2)`, [nonce, new Date(Date.now() + NONCE_TTL_MS)]));
    return nonce;
  }

  private async consumeNonce(nonce: string | undefined) {
    if (!nonce) throw new AcmeProblem('badNonce', 'Missing nonce');
    const r = await this.tenantContext.withSystemContext(c => c.query(`DELETE FROM acme_nonces WHERE nonce = $1 AND expires_at > NOW() RETURNING nonce`, [nonce]));
    if (!r.rowCount) throw new AcmeProblem('badNonce', 'Nonce is unknown, used or expired');
  }

  /** Validates url, nonce and signature; resolves the account for "kid" requests. */
  private async verify(body: any, url: string, base: string, mode: 'jwk' | 'kid' | 'either'): Promise<Verified> {
    const { jws, header, payload, postAsGet } = parseJws(body);
    if (header.url !== url) throw new AcmeProblem('unauthorized', `JWS url "${header.url}" does not match the request URL`, 401);
    await this.consumeNonce(header.nonce);
    if (header.jwk) {
      if (mode === 'kid') throw new AcmeProblem('malformed', 'This resource requires "kid"');
      verifyJws(jws, header.alg, header.jwk);
      return { header, payload, postAsGet, jwk: publicJwk(header.jwk) };
    }
    if (mode === 'jwk') throw new AcmeProblem('malformed', 'This resource requires "jwk"');
    const prefix = `${base}/acct/`;
    if (!header.kid?.startsWith(prefix)) throw new AcmeProblem('accountDoesNotExist', 'Unknown account URL', 400);
    const id = header.kid.slice(prefix.length);
    const account = await this.tenantContext.withSystemContext(async c =>
      (await c.query(`SELECT * FROM acme_accounts WHERE id::text = $1`, [id])).rows[0],
    );
    if (!account) throw new AcmeProblem('accountDoesNotExist', 'Unknown account', 400);
    if (account.status !== 'valid') throw new AcmeProblem('unauthorized', `Account is ${account.status}`, 403);
    verifyJws(jws, header.alg, account.jwk);
    return { header, payload, postAsGet, account };
  }

  // ------------------------------------------------------------------ accounts
  async newAccount(body: any, base: string): Promise<AcmeReply> {
    const url = `${base}/new-account`;
    const v = await this.verify(body, url, base, 'jwk');
    const thumb = jwkThumbprint(v.jwk!);
    const existing = await this.tenantContext.withSystemContext(async c => (await c.query(`SELECT * FROM acme_accounts WHERE thumbprint = $1`, [thumb])).rows[0]);
    if (existing) return { status: 200, body: this.accountJson(existing, base), headers: { Location: `${base}/acct/${existing.id}` } };
    if (v.payload?.onlyReturnExisting) throw new AcmeProblem('accountDoesNotExist', 'No account exists for this key', 400);
    if (v.payload?.termsOfServiceAgreed === false) throw new AcmeProblem('userActionRequired', 'Terms of service must be agreed', 403);
    if (!v.payload?.externalAccountBinding) throw new AcmeProblem('externalAccountRequired', 'An external account binding (EAB) key from CertFlow is required', 403);

    let eabRow: any = null;
    await verifyEab(v.payload.externalAccountBinding, v.jwk!, url, async kid => {
      eabRow = await this.tenantContext.withSystemContext(async c => (await c.query(`SELECT * FROM acme_eab_keys WHERE kid = $1 AND status = 'ACTIVE'`, [kid])).rows[0]);
      if (!eabRow) return null;
      const enc = JSON.parse(eabRow.encrypted_hmac);
      return fromB64u(this.cryptoService.decryptAes256Gcm(enc.ciphertext, enc.iv, enc.tag));
    });
    const contact = (Array.isArray(v.payload.contact) ? v.payload.contact : []).map(String);
    if (contact.some((m: string) => !/^mailto:[^@\s,]+@[^@\s,]+$/.test(m))) throw new AcmeProblem('invalidContact', 'Contacts must be mailto: URIs');
    const acct = await this.tenantContext.withTenantContext(eabRow.tenant_id, async c => {
      const r = await c.query(
        `INSERT INTO acme_accounts (tenant_id, eab_key_id, jwk, thumbprint, contact) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [eabRow.tenant_id, eabRow.id, JSON.stringify(v.jwk), thumb, contact],
      );
      await c.query(`UPDATE acme_eab_keys SET used_at = NOW() WHERE id = $1`, [eabRow.id]);
      return r.rows[0];
    });
    await this.audit(eabRow.tenant_id, AuditAction.ACME_ACCOUNT_CREATED, acct.id, { eabKey: eabRow.name, kid: eabRow.kid, contact });
    return { status: 201, body: this.accountJson(acct, base), headers: { Location: `${base}/acct/${acct.id}` } };
  }

  async account(body: any, base: string, id: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/acct/${id}`, base, 'kid');
    if (v.account.id !== id) throw new AcmeProblem('unauthorized', 'Not your account', 403);
    let acct = v.account;
    if (!v.postAsGet && v.payload) {
      if (v.payload.status === 'deactivated') {
        acct = await this.tenantContext.withTenantContext(acct.tenant_id, async c => (await c.query(`UPDATE acme_accounts SET status = 'deactivated' WHERE id = $1 RETURNING *`, [id])).rows[0]);
      } else if (Array.isArray(v.payload.contact)) {
        acct = await this.tenantContext.withTenantContext(acct.tenant_id, async c =>
          (await c.query(`UPDATE acme_accounts SET contact = $2 WHERE id = $1 RETURNING *`, [id, v.payload.contact.map(String)])).rows[0],
        );
      }
    }
    return { status: 200, body: this.accountJson(acct, base), headers: { Location: `${base}/acct/${id}` } };
  }

  async accountOrders(body: any, base: string, id: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/acct/${id}/orders`, base, 'kid');
    if (v.account.id !== id) throw new AcmeProblem('unauthorized', 'Not your account', 403);
    const rows = await this.tenantContext.withTenantContext(v.account.tenant_id, async c =>
      (await c.query(`SELECT id FROM acme_orders WHERE account_id = $1 AND status IN ('pending', 'ready', 'processing') ORDER BY created_at DESC LIMIT 200`, [id])).rows,
    );
    return { status: 200, body: { orders: rows.map(r => `${base}/order/${r.id}`) } };
  }

  private accountJson(a: any, base: string) {
    return { status: a.status, contact: a.contact || [], orders: `${base}/acct/${a.id}/orders`, createdAt: a.created_at };
  }

  // ------------------------------------------------------------------ orders
  async newOrder(body: any, base: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/new-order`, base, 'kid');
    const tenantId = v.account.tenant_id;
    const ids = v.payload?.identifiers;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100) throw new AcmeProblem('malformed', 'identifiers must be a non-empty array (max 100)');
    const names = [...new Set(ids.map((i: any) => {
      if (i?.type !== 'dns') throw new AcmeProblem('unsupportedIdentifier', `Identifier type ${i?.type} is not supported`);
      return String(i.value || '').trim().toLowerCase().replace(/\.$/, '');
    }))] as string[];
    const eab = await this.eabFor(tenantId, v.account.eab_key_id);
    await this.checkNames(tenantId, eab, names);
    if (v.payload.notBefore || v.payload.notAfter) {
      // Validity is set by policy; explicit windows are not supported.
      throw new AcmeProblem('malformed', 'notBefore/notAfter are not supported; validity comes from the EAB key policy');
    }
    const order = await this.tenantContext.withTenantContext(tenantId, async c => {
      const expires = new Date(Date.now() + ORDER_TTL_MS);
      const o = (
        await c.query(
          `INSERT INTO acme_orders (tenant_id, account_id, identifiers, status, expires_at) VALUES ($1, $2, $3, 'pending', $4) RETURNING *`,
          [tenantId, v.account.id, JSON.stringify(names.map(value => ({ type: 'dns', value }))), expires],
        )
      ).rows[0];
      for (const n of names) {
        const wildcard = n.startsWith('*.');
        const a = (
          await c.query(
            `INSERT INTO acme_authorizations (tenant_id, order_id, identifier, wildcard, status, expires_at) VALUES ($1, $2, $3, $4, 'pending', $5) RETURNING id`,
            [tenantId, o.id, wildcard ? n.slice(2) : n, wildcard, expires],
          )
        ).rows[0];
        // Wildcards can only be validated through DNS (RFC 8555 7.1.3).
        for (const type of wildcard ? ['dns-01'] : ['http-01', 'dns-01']) {
          await c.query(`INSERT INTO acme_challenges (tenant_id, authorization_id, type, token, status) VALUES ($1, $2, $3, $4, 'pending')`, [
            tenantId, a.id, type, b64u(crypto.randomBytes(24)),
          ]);
        }
      }
      return o;
    });
    return { status: 201, body: await this.orderJson(tenantId, order.id, base), headers: { Location: `${base}/order/${order.id}` } };
  }

  async order(body: any, base: string, id: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/order/${id}`, base, 'kid');
    await this.ownOrder(v.account, id);
    return { status: 200, body: await this.orderJson(v.account.tenant_id, id, base), headers: { Location: `${base}/order/${id}` } };
  }

  private async ownOrder(account: any, id: string) {
    const o = await this.tenantContext.withTenantContext(account.tenant_id, async c => (await c.query(`SELECT * FROM acme_orders WHERE id::text = $1`, [id])).rows[0]);
    if (!o || o.account_id !== account.id) throw new AcmeProblem('malformed', 'Order not found', 404);
    return o;
  }

  /** Recomputes the order status from its authorizations and returns the RFC 8555 order object. */
  private async orderJson(tenantId: string, id: string, base: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      let o = (await c.query(`SELECT * FROM acme_orders WHERE id = $1`, [id])).rows[0];
      const authz = (await c.query(`SELECT id, status FROM acme_authorizations WHERE order_id = $1 ORDER BY created_at, identifier`, [id])).rows;
      let status = o.status;
      if (['pending', 'ready'].includes(status) && new Date(o.expires_at).getTime() < Date.now()) status = 'invalid';
      else if (status === 'pending') {
        if (authz.some(a => a.status === 'invalid')) status = 'invalid';
        else if (authz.every(a => a.status === 'valid')) status = 'ready';
      }
      if (status !== o.status) o = (await c.query(`UPDATE acme_orders SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`, [id, status])).rows[0];
      return {
        status: o.status,
        expires: new Date(o.expires_at).toISOString(),
        identifiers: o.identifiers,
        authorizations: authz.map(a => `${base}/authz/${a.id}`),
        finalize: `${base}/order/${o.id}/finalize`,
        ...(o.certificate_pem ? { certificate: `${base}/cert/${o.id}` } : {}),
        ...(o.error ? { error: o.error } : {}),
      };
    });
  }

  // ------------------------------------------------------------------ authorizations & challenges
  async authz(body: any, base: string, id: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/authz/${id}`, base, 'kid');
    const tenantId = v.account.tenant_id;
    const a = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT a.*, o.account_id FROM acme_authorizations a JOIN acme_orders o ON o.id = a.order_id WHERE a.id::text = $1`, [id])).rows[0],
    );
    if (!a || a.account_id !== v.account.id) throw new AcmeProblem('malformed', 'Authorization not found', 404);
    if (!v.postAsGet && v.payload?.status === 'deactivated') {
      await this.tenantContext.withTenantContext(tenantId, c => c.query(`UPDATE acme_authorizations SET status = 'deactivated' WHERE id = $1`, [id]));
    }
    return { status: 200, body: await this.authzJson(tenantId, id, base) };
  }

  private async authzJson(tenantId: string, id: string, base: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const a = (await c.query(`SELECT * FROM acme_authorizations WHERE id = $1`, [id])).rows[0];
      const ch = (await c.query(`SELECT * FROM acme_challenges WHERE authorization_id = $1 ORDER BY type DESC`, [id])).rows;
      return {
        identifier: { type: 'dns', value: a.identifier },
        status: a.status === 'pending' && new Date(a.expires_at).getTime() < Date.now() ? 'expired' : a.status,
        expires: new Date(a.expires_at).toISOString(),
        ...(a.wildcard ? { wildcard: true } : {}),
        challenges: ch.map(x => this.challengeJson(x, base)),
      };
    });
  }

  private challengeJson(x: any, base: string) {
    return {
      type: x.type, url: `${base}/chall/${x.id}`, token: x.token, status: x.status,
      ...(x.validated_at ? { validated: new Date(x.validated_at).toISOString() } : {}),
      ...(x.error ? { error: x.error } : {}),
    };
  }

  async challenge(body: any, base: string, id: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/chall/${id}`, base, 'kid');
    const tenantId = v.account.tenant_id;
    const ch = await this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(
          `SELECT ch.*, a.identifier, a.status AS authz_status, a.id AS authz_id, o.account_id FROM acme_challenges ch
             JOIN acme_authorizations a ON a.id = ch.authorization_id JOIN acme_orders o ON o.id = a.order_id WHERE ch.id::text = $1`,
          [id],
        )
      ).rows[0],
    );
    if (!ch || ch.account_id !== v.account.id) throw new AcmeProblem('malformed', 'Challenge not found', 404);
    let row = ch;
    // A non-empty payload ({}) asks the server to validate (RFC 8555 7.5.1).
    if (!v.postAsGet && ch.status === 'pending' && ch.authz_status === 'pending') {
      row = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`UPDATE acme_challenges SET status = 'processing' WHERE id = $1 RETURNING *`, [id])).rows[0]);
      const keyAuth = `${ch.token}.${v.account.thumbprint}`;
      setImmediate(() => this.validate(tenantId, ch, keyAuth).catch(e => this.logger.warn(`ACME validation ${id}: ${e.message}`)));
    }
    return { status: 200, body: this.challengeJson(row, base), headers: { Link: `<${base}/authz/${ch.authz_id}>;rel="up"` } };
  }

  private async validate(tenantId: string, ch: any, keyAuth: string) {
    let error = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        if (ch.type === 'http-01') {
          const body = await this.fetchHttp01(ch.identifier, ch.token);
          if (body.trim() === keyAuth) {
            error = '';
            break;
          }
          error = `http-01: expected the key authorization at /.well-known/acme-challenge/${ch.token}, got ${JSON.stringify(body.trim().slice(0, 80))}`;
        } else {
          const digest = b64u(crypto.createHash('sha256').update(keyAuth).digest());
          if (await DnsService.lookupMatches(`_acme-challenge.${ch.identifier}`, 'TXT', digest)) {
            error = '';
            break;
          }
          error = `dns-01: TXT _acme-challenge.${ch.identifier} does not contain the expected value`;
        }
      } catch (e: any) {
        error = `${ch.type}: ${e.message}`;
      }
      await new Promise(r => setTimeout(r, 3000));
    }
    await this.tenantContext.withTenantContext(tenantId, async c => {
      if (!error) {
        await c.query(`UPDATE acme_challenges SET status = 'valid', validated_at = NOW(), error = NULL WHERE id = $1`, [ch.id]);
        await c.query(`UPDATE acme_authorizations SET status = 'valid' WHERE id = $1 AND status = 'pending'`, [ch.authorization_id]);
      } else {
        const type = ch.type === 'http-01' ? (/ECONNREFUSED|ENOTFOUND|timed out|EHOSTUNREACH/.test(error) ? 'connection' : 'incorrectResponse') : 'unauthorized';
        await c.query(`UPDATE acme_challenges SET status = 'invalid', error = $2 WHERE id = $1`, [ch.id, JSON.stringify(new AcmeProblem(type, error, 403).toJSON())]);
        await c.query(`UPDATE acme_authorizations SET status = 'invalid' WHERE id = $1 AND status = 'pending'`, [ch.authorization_id]);
      }
    });
  }

  /** GET http://<name>/.well-known/acme-challenge/<token> (port 80), following up to 5 redirects. */
  private fetchHttp01(identifier: string, token: string): Promise<string> {
    const path = `/.well-known/acme-challenge/${token}`;
    const first = this.http01Target ? `http://${this.http01Target}${path}` : `http://${identifier}${path}`;
    const get = (url: string, hops: number): Promise<string> =>
      new Promise((resolve, reject) => {
        const u = new URL(url);
        const mod = u.protocol === 'https:' ? https : http;
        const req = mod.request(
          { method: 'GET', hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, timeout: 10_000,
            headers: { Host: hops === 0 ? identifier : u.host, 'User-Agent': 'CertFlow-ACME-validator' }, rejectUnauthorized: false } as any,
          res => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location && hops < 5) {
              res.resume();
              resolve(get(new URL(res.headers.location, url).toString(), hops + 1));
              return;
            }
            if ((res.statusCode || 0) !== 200) {
              res.resume();
              reject(new Error(`HTTP ${res.statusCode} from ${u.host}`));
              return;
            }
            let t = '';
            res.setEncoding('utf8');
            res.on('data', d => {
              t += d;
              if (t.length > 4096) req.destroy(new Error('response too large'));
            });
            res.on('end', () => resolve(t));
          },
        );
        req.on('timeout', () => req.destroy(new Error('timed out')));
        req.on('error', reject);
        req.end();
      });
    return get(first, 0);
  }

  // ------------------------------------------------------------------ finalize & certificate
  async finalize(body: any, base: string, id: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/order/${id}/finalize`, base, 'kid');
    const tenantId = v.account.tenant_id;
    await this.ownOrder(v.account, id);
    const current = await this.orderJson(tenantId, id, base);
    if (current.status !== 'ready') throw new AcmeProblem('orderNotReady', `Order is ${current.status}`, 403);
    if (typeof v.payload?.csr !== 'string') throw new AcmeProblem('malformed', 'csr is required');
    const der = fromB64u(v.payload.csr);
    const csrPem = `-----BEGIN CERTIFICATE REQUEST-----\n${der.toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE REQUEST-----\n`;
    let csr: x509.Pkcs10CertificateRequest;
    try {
      csr = new x509.Pkcs10CertificateRequest(der);
    } catch {
      throw new AcmeProblem('badCSR', 'CSR could not be parsed');
    }
    if (!(await csr.verify())) throw new AcmeProblem('badCSR', 'CSR signature is invalid');
    const sanExt = csr.extensions.find(e => e instanceof x509.SubjectAlternativeNameExtension) as x509.SubjectAlternativeNameExtension | undefined;
    const csrNames = new Set<string>([
      ...(sanExt?.names.items.filter((n: x509.GeneralName) => n.type === 'dns').map((n: x509.GeneralName) => n.value.toLowerCase()) ?? []),
      ...csr.subjectName.getField('CN').map((s: string) => s.toLowerCase()),
    ]);
    const names: string[] = current.identifiers.map((i: any) => i.value as string);
    if (csrNames.size !== names.length || names.some(n => !csrNames.has(n))) {
      throw new AcmeProblem('badCSR', `CSR names (${[...csrNames].join(', ')}) must equal the order identifiers (${names.join(', ')})`);
    }
    const keyAlgorithm = keyAlgorithmOf(Buffer.from(csr.publicKey.rawData));
    const eab = await this.eabFor(tenantId, v.account.eab_key_id);
    const cn = names.find(n => !n.startsWith('*.')) ?? names[0]!;

    const certificateId = await this.tenantContext.withTenantContext(tenantId, async c => {
      if (!(await hasCertificateRoom(c, tenantId))) {
        throw new AcmeProblem('unauthorized', 'Certificate limit of your plan reached. Revoke unused certificates or upgrade the plan.', 403);
      }
      const r = await c.query(
        `INSERT INTO certificates (tenant_id, domain, sans, status, key_algorithm, tracking_mode, issuer, product_id, auto_renew)
         VALUES ($1, $2, $3, 'AWAITING_CA_VERIFICATION', $4, 'ACME_CLIENT', 'Pending issuance', $5, false) RETURNING id`,
        [tenantId, cn, names, keyAlgorithm, eab.product_id],
      );
      await c.query(`UPDATE acme_orders SET status = 'processing', certificate_id = $2, updated_at = NOW() WHERE id = $1`, [id, r.rows[0].id]);
      return r.rows[0].id as string;
    });

    try {
      let out: IssuedCertificate | null;
      if (eab.issuer === 'INTERNAL') {
        const s = await this.internalCa.signCsr(tenantId, csrPem, names, eab.max_validity_days);
        out = { ...s, issuedBy: s.issuer || 'CertFlow Internal CA', purchasedFrom: 'INTERNAL', provider: 'INTERNAL' };
      } else {
        out = await this.issuerOrders.order(tenantId, { placementId: null, certificateId, issuer: eab.issuer, names, csrPem, keyAlgorithm });
      }
      if (out) await this.completeOrder(tenantId, id, certificateId, out);
    } catch (e: any) {
      const p = e instanceof AcmeProblem ? e : new AcmeProblem(e?.status === 400 ? 'rejectedIdentifier' : 'serverInternal', `Issuance failed: ${e.message}`, e?.status === 400 ? 400 : 500);
      await this.tenantContext.withTenantContext(tenantId, async c => {
        await c.query(`UPDATE acme_orders SET status = 'invalid', error = $2, updated_at = NOW() WHERE id = $1`, [id, JSON.stringify(p.toJSON())]);
        await c.query(`DELETE FROM certificates WHERE id = $1 AND status = 'AWAITING_CA_VERIFICATION'`, [certificateId]);
      });
    }
    const o = await this.orderJson(tenantId, id, base);
    return { status: 200, body: o, headers: { Location: `${base}/order/${id}`, ...(o.status === 'processing' ? { 'Retry-After': '10' } : {}) } };
  }

  private async completeOrder(tenantId: string, orderId: string, certificateId: string, out: IssuedCertificate) {
    const chain = [out.certificatePem.trim(), out.chainPem?.trim()].filter(Boolean).join('\n') + '\n';
    await this.tenantContext.withTenantContext(tenantId, async c => {
      await c.query(
        `UPDATE certificates SET certificate_pem = $2, chain_pem = $3, fingerprint_sha256 = $4, serial_number = $5, not_before = $6, not_after = $7,
                issuer = $8, issued_by = $8, purchased_from = $9, status = 'ACTIVE', updated_at = NOW() WHERE id = $1`,
        [certificateId, out.certificatePem, out.chainPem ?? null, out.fingerprintSha256, out.serialNumber, new Date(out.notBefore), new Date(out.notAfter), out.issuedBy, out.purchasedFrom],
      );
      await c.query(`UPDATE acme_orders SET status = 'valid', certificate_pem = $2, not_before = $3, not_after = $4, error = NULL, updated_at = NOW() WHERE id = $1`, [
        orderId, chain, new Date(out.notBefore), new Date(out.notAfter),
      ]);
    });
    await this.audit(tenantId, AuditAction.ACME_CERT_ISSUED, certificateId, { orderId, fingerprint: out.fingerprintSha256, issuedBy: out.issuedBy, notAfter: out.notAfter });
  }

  async certificate(body: any, base: string, id: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/cert/${id}`, base, 'kid');
    const o = await this.ownOrder(v.account, id);
    if (!o.certificate_pem) throw new AcmeProblem('malformed', 'Certificate not available', 404);
    return { status: 200, text: o.certificate_pem, contentType: 'application/pem-certificate-chain' };
  }

  async revokeCert(body: any, base: string): Promise<AcmeReply> {
    const v = await this.verify(body, `${base}/revoke-cert`, base, 'either');
    if (typeof v.payload?.certificate !== 'string') throw new AcmeProblem('malformed', 'certificate is required');
    let fp: string;
    try {
      fp = new crypto.X509Certificate(fromB64u(v.payload.certificate)).fingerprint256.replace(/:/g, '').toLowerCase();
    } catch {
      throw new AcmeProblem('malformed', 'certificate is not valid DER');
    }
    const found = await this.tenantContext.withSystemContext(async c =>
      (
        await c.query(
          `SELECT o.tenant_id, o.account_id, ce.id AS certificate_id, ce.status FROM acme_orders o JOIN certificates ce ON ce.id = o.certificate_id
            WHERE ce.fingerprint_sha256 = $1 LIMIT 1`,
          [fp],
        )
      ).rows[0],
    );
    if (!found) throw new AcmeProblem('unauthorized', 'Certificate was not issued by this server', 403);
    // Either the ordering account, or the certificate key itself (jwk = certificate public key).
    const byAccount = v.account && v.account.id === found.account_id;
    const byKey = v.jwk && jwkThumbprint(v.jwk) === jwkThumbprint(new crypto.X509Certificate(fromB64u(v.payload.certificate)).publicKey.export({ format: 'jwk' }) as any);
    if (!byAccount && !byKey) throw new AcmeProblem('unauthorized', 'Not authorized to revoke this certificate', 403);
    if (found.status === 'REVOKED') throw new AcmeProblem('alreadyRevoked', 'Certificate is already revoked');
    const reasonNames: Record<number, string> = { 0: 'UNSPECIFIED', 1: 'KEY_COMPROMISE', 3: 'AFFILIATION_CHANGED', 4: 'SUPERSEDED', 5: 'CESSATION_OF_OPERATION', 9: 'PRIVILEGE_WITHDRAWN' };
    const reasonCode = Number(v.payload.reason ?? 0);
    if (!(reasonCode in reasonNames)) throw new AcmeProblem('badRevocationReason', 'Unsupported revocation reason');
    const pem = new crypto.X509Certificate(fromB64u(v.payload.certificate)).toString();
    const internal = await this.internalCa.isIssuedByInternalCa(found.tenant_id, pem);
    await this.tenantContext.withTenantContext(found.tenant_id, c =>
      c.query(
        `UPDATE certificates SET status = 'REVOKED', revoked_at = COALESCE(revoked_at, NOW()), revocation_reason = $2, auto_renew = false,
                ca_revocation_status = $3, ca_revocation_detail = $4, updated_at = NOW()
          WHERE id = $1`,
        [
          found.certificate_id,
          reasonNames[reasonCode],
          internal ? 'PUBLISHED' : 'ACTION_REQUIRED',
          internal
            ? 'Revoked through ACME; on the internal CA CRL and OCSP.'
            : 'Revoked through ACME in CLM; also revoke it at the issuing CA, which still lists it as valid.',
        ],
      ),
    );
    if (internal) await this.internalCa.invalidateCrl(found.tenant_id);
    await this.audit(found.tenant_id, AuditAction.CERT_REVOKED, found.certificate_id, { via: 'ACME', reason: v.payload.reason ?? 0 });
    return { status: 200 };
  }

  // ------------------------------------------------------------------ policy
  private async eabFor(tenantId: string, eabId: string) {
    const e = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM acme_eab_keys WHERE id = $1`, [eabId])).rows[0]);
    if (!e || e.status !== 'ACTIVE') throw new AcmeProblem('unauthorized', 'The external account key of this account was revoked', 403);
    return e;
  }

  /** Every name must be on the EAB key's allow-list, or (empty list) owned by the key's product. */
  private async checkNames(tenantId: string, eab: any, names: string[]) {
    const entries = eab.allowed_names?.length
      ? []
      : await this.tenantContext.withTenantContext(tenantId, async c =>
          (await c.query(`SELECT name FROM domain_entries WHERE product_id = $1 AND status = 'ASSIGNED'`, [eab.product_id])).rows.map(r => r.name as string),
        );
    const sub: { type: string; detail: string; identifier: { type: string; value: string } }[] = [];
    for (const n of names) {
      const wildcard = n.startsWith('*.');
      const b = wildcard ? n.slice(2) : n;
      let problem = '';
      if (!isValidDnsName(n, wildcard)) problem = 'is not a valid DNS name';
      else if (eab.allowed_names?.length) {
        const ok = eab.allowed_names.some((p: string) => p === n || (p.startsWith('*.') && (b === p.slice(2) ? wildcard : b.endsWith(p.slice(1)))));
        if (!ok) problem = 'is not on the allow-list of this ACME key';
      } else if (!eab.product_id || !entries.some(e => b === e || b.endsWith(`.${e}`))) {
        problem = 'does not belong to the product of this ACME key';
      }
      if (problem) sub.push({ type: 'urn:ietf:params:acme:error:rejectedIdentifier', detail: `${n} ${problem}`, identifier: { type: 'dns', value: n } });
    }
    if (sub.length) throw new AcmeProblem('rejectedIdentifier', sub.map(s => s.detail).join('; '), 400, sub);
  }

  // ------------------------------------------------------------------ EAB key management (portal API)
  async listEabKeys(tenantId: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const r = await c.query(
        `SELECT k.*, p.name AS product_name, (SELECT COUNT(*) FROM acme_accounts a WHERE a.eab_key_id = k.id) AS accounts
           FROM acme_eab_keys k LEFT JOIN products p ON p.id = k.product_id ORDER BY k.created_at DESC`,
      );
      return r.rows.map(k => ({
        id: k.id, kid: k.kid, name: k.name, productId: k.product_id, productName: k.product_name, issuer: k.issuer, allowedNames: k.allowed_names,
        maxValidityDays: k.max_validity_days, status: k.status, usedAt: k.used_at, accounts: Number(k.accounts), createdBy: k.created_by, createdAt: k.created_at,
      }));
    });
  }

  async createEabKey(
    tenantId: string,
    dto: { name: string; productId?: string; issuer?: string; allowedNames?: string[]; maxValidityDays?: number },
    actor: { id?: string; email?: string },
  ) {
    const issuer = dto.issuer || 'INTERNAL';
    if (issuer !== 'INTERNAL') {
      const info = await this.issuerOrders.describe(tenantId, issuer);
      if (info.custody !== 'CSR') throw new BadRequestException('ACME clients send a CSR; choose an issuer that signs CSRs (not a cloud-managed key issuer)');
    }
    const allowed = [...new Set((dto.allowedNames || []).map(s => s.trim().toLowerCase()).filter(Boolean))];
    for (const n of allowed) if (!isValidDnsName(n, n.startsWith('*.'))) throw new BadRequestException(`${n} is not a valid DNS name or *.pattern`);
    if (!dto.productId && !allowed.length) throw new BadRequestException('Choose a product or list the allowed names');
    const days = Math.min(Math.max(Number(dto.maxValidityDays || 90), 1), 397);
    const kid = `cf_${b64u(crypto.randomBytes(12))}`;
    const hmac = crypto.randomBytes(32);
    const enc = this.cryptoService.encryptAes256Gcm(b64u(hmac));
    const row = await this.tenantContext.withTenantContext(tenantId, async c => {
      if (dto.productId && !(await c.query(`SELECT 1 FROM products WHERE id = $1`, [dto.productId])).rows[0]) throw new NotFoundException('Product not found');
      return (
        await c.query(
          `INSERT INTO acme_eab_keys (tenant_id, kid, encrypted_hmac, name, product_id, issuer, allowed_names, max_validity_days, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [tenantId, kid, JSON.stringify(enc), dto.name.trim().slice(0, 128), dto.productId || null, issuer, allowed, days, actor.email || actor.id || null],
        )
      ).rows[0];
    });
    await this.audit(tenantId, AuditAction.ACME_EAB_CREATED, row.id, { name: dto.name, kid, productId: dto.productId, issuer, allowedNames: allowed }, actor);
    // The HMAC key is shown exactly once.
    return { id: row.id, kid, hmacKey: b64u(hmac), maxValidityDays: days };
  }

  async revokeEabKey(tenantId: string, id: string, actor: { id?: string; email?: string }) {
    const r = await this.tenantContext.withTenantContext(tenantId, async c => {
      const k = (await c.query(`UPDATE acme_eab_keys SET status = 'REVOKED' WHERE id = $1 RETURNING kid`, [id])).rows[0];
      if (k) await c.query(`UPDATE acme_accounts SET status = 'revoked' WHERE eab_key_id = $1`, [id]);
      return k;
    });
    if (!r) throw new NotFoundException('ACME key not found');
    await this.audit(tenantId, AuditAction.ACME_EAB_REVOKED, id, { kid: r.kid }, actor);
  }

  private audit(tenantId: string, action: AuditAction, id: string, metadata: Record<string, unknown>, actor?: { id?: string; email?: string }) {
    return this.auditLogs.log(tenantId, {
      actorType: actor ? AuditActorType.USER : AuditActorType.SYSTEM, actorId: actor?.id || 'acme', actorEmail: actor?.email,
      action, resourceType: action === AuditAction.ACME_EAB_CREATED || action === AuditAction.ACME_EAB_REVOKED ? 'ACME_EAB_KEY' : 'CERTIFICATE', resourceId: id, metadata,
    });
  }
}

function keyAlgorithmOf(spkiDer: Buffer): string {
  const k = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
  if (k.asymmetricKeyType === 'ec') return k.asymmetricKeyDetails?.namedCurve === 'secp384r1' ? 'ECDSA_P384' : 'ECDSA_P256';
  return (k.asymmetricKeyDetails?.modulusLength ?? 2048) >= 4096 ? 'RSA_4096' : 'RSA_2048';
}
