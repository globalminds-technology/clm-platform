import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import * as x509 from '@peculiar/x509';
import { AsnConvert, OctetString } from '@peculiar/asn1-schema';
import * as ocsp from '@peculiar/asn1-ocsp';
import { AlgorithmIdentifier, Certificate as AsnCertificate, CRLNumber, CRLReason, CRLReasons } from '@peculiar/asn1-x509';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { CryptoService } from '../../shared/crypto/crypto.service';

x509.cryptoProvider.set(crypto.webcrypto as any);
type CryptoKey = crypto.webcrypto.CryptoKey;
type CryptoKeyPair = crypto.webcrypto.CryptoKeyPair;

const ALG = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
const CA_VALIDITY_YEARS = 10;
export const INTERNAL_CERT_VALIDITY_DAYS = 90;

/** RFC 5280 reason codes for the reasons the portal offers. */
const REASON_CODES: Record<string, number> = {
  UNSPECIFIED: 0,
  KEY_COMPROMISE: 1,
  CA_COMPROMISE: 2,
  AFFILIATION_CHANGED: 3,
  SUPERSEDED: 4,
  CESSATION_OF_OPERATION: 5,
  PRIVILEGE_WITHDRAWN: 9,
};
const OCSP_HASHES: Record<string, string> = {
  '1.3.14.3.2.26': 'sha1',
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
};
const ECDSA_SHA256_OID = '1.2.840.10045.4.3.2';
const CRL_TTL_MS = 60_000;
const CRL_VALIDITY_MS = 24 * 3600_000;
const OCSP_VALIDITY_MS = 3600_000;

/** Base URL for CRL/OCSP (plain HTTP is normal for these; set PKI_BASE_URL in production). */
export function pkiBaseUrl(): string {
  if (process.env.PKI_BASE_URL) return process.env.PKI_BASE_URL.replace(/\/$/, '');
  return `${(process.env.API_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '')}/pki`;
}

const normSerial = (hex: string) => hex.toUpperCase().replace(/^0+/, '') || '0';

interface LoadedCa {
  cert: x509.X509Certificate;
  privateKey: CryptoKey;
  nodeKey: crypto.KeyObject;
  publicId: string;
  tenantId: string;
}

export interface SignedCertificate {
  certificatePem: string;
  chainPem: string;
  serialNumber: string;
  fingerprintSha256: string;
  notBefore: string;
  notAfter: string;
  issuer: string;
}

/**
 * Per-tenant internal CA. It signs CSRs produced on substations, so the leaf private key
 * never leaves the customer host. The CA key is generated here and stored encrypted
 * (AES-256-GCM with the platform master key).
 */
@Injectable()
export class InternalCaService {
  private readonly logger = new Logger(InternalCaService.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly cryptoService: CryptoService,
  ) {}

  async getCaCertificatePem(tenantId: string): Promise<string> {
    return (await this.loadOrCreate(tenantId)).cert.toString('pem');
  }

  /** Signs a CSR for the given names. The CSR's own subject is ignored; the names are ours. */
  async signCsr(tenantId: string, csrPem: string, names: string[], validityDays = INTERNAL_CERT_VALIDITY_DAYS): Promise<SignedCertificate> {
    let csr: x509.Pkcs10CertificateRequest;
    try {
      csr = new x509.Pkcs10CertificateRequest(csrPem);
    } catch {
      throw new BadRequestException('CSR could not be parsed');
    }
    if (!(await csr.verify())) throw new BadRequestException('CSR signature is invalid');
    if (!names.length) throw new BadRequestException('No names to certify');

    const ca = await this.loadOrCreate(tenantId);
    const notBefore = new Date(Date.now() - 60_000);
    const notAfter = new Date(notBefore.getTime() + validityDays * 86_400_000);
    if (notAfter > ca.cert.notAfter) throw new BadRequestException('Internal CA expires before this certificate would');

    const serialNumber = '01' + crypto.randomBytes(15).toString('hex');
    const leaf = await x509.X509CertificateGenerator.create({
      serialNumber,
      subject: `CN=${names[0]}`,
      issuer: ca.cert.subject,
      notBefore,
      notAfter,
      publicKey: csr.publicKey,
      signingKey: ca.privateKey,
      signingAlgorithm: ALG,
      extensions: [
        new x509.BasicConstraintsExtension(false, undefined, true),
        new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature | x509.KeyUsageFlags.keyEncipherment, true),
        new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth, x509.ExtendedKeyUsage.clientAuth], false),
        new x509.SubjectAlternativeNameExtension(names.map(n => ({ type: 'dns' as const, value: n })), false),
        await x509.AuthorityKeyIdentifierExtension.create(ca.cert, false),
        await x509.SubjectKeyIdentifierExtension.create(csr.publicKey, false),
        ...this.revocationExtensions(ca.publicId),
      ],
    });
    const certificatePem = leaf.toString('pem');
    return {
      certificatePem,
      chainPem: ca.cert.toString('pem'),
      serialNumber: serialNumber.toUpperCase(),
      fingerprintSha256: new crypto.X509Certificate(certificatePem).fingerprint256.replace(/:/g, '').toLowerCase(),
      notBefore: notBefore.toISOString(),
      notAfter: notAfter.toISOString(),
      issuer: ca.cert.subject,
    };
  }

  private async loadOrCreate(tenantId: string): Promise<LoadedCa> {
    const existing = await this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(`SELECT tenant_id, public_id, certificate_pem, encrypted_private_key FROM internal_cas WHERE tenant_id = $1`, [tenantId]);
      return res.rows[0];
    });
    if (existing) return this.decode(existing);

    const keys = (await crypto.webcrypto.subtle.generateKey(ALG, true, ['sign', 'verify'])) as CryptoKeyPair;
    const notBefore = new Date(Date.now() - 60_000);
    const notAfter = new Date(notBefore);
    notAfter.setUTCFullYear(notAfter.getUTCFullYear() + CA_VALIDITY_YEARS);
    const cert = await x509.X509CertificateGenerator.createSelfSigned({
      serialNumber: '01' + crypto.randomBytes(15).toString('hex'),
      name: `CN=CertFlow Internal CA ${tenantId.slice(0, 8)}, O=CertFlow`,
      notBefore,
      notAfter,
      keys,
      signingAlgorithm: ALG,
      extensions: [
        new x509.BasicConstraintsExtension(true, 0, true),
        new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
        await x509.SubjectKeyIdentifierExtension.create(keys.publicKey, false),
      ],
    });
    const pkcs8 = Buffer.from(await crypto.webcrypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
    const enc = this.cryptoService.encryptAes256Gcm(pkcs8);
    const stored = JSON.stringify(enc);
    // Concurrent first use: keep whichever CA was stored first.
    const row = await this.tenantContext.withTenantContext(tenantId, async client => {
      await client.query(
        `INSERT INTO internal_cas (tenant_id, certificate_pem, encrypted_private_key) VALUES ($1, $2, $3) ON CONFLICT (tenant_id) DO NOTHING`,
        [tenantId, cert.toString('pem'), stored],
      );
      return (await client.query(`SELECT tenant_id, public_id, certificate_pem, encrypted_private_key FROM internal_cas WHERE tenant_id = $1`, [tenantId])).rows[0];
    });
    this.logger.log(`Internal CA ready for tenant ${tenantId}`);
    return this.decode(row);
  }

  private async decode(row: { tenant_id: string; public_id: string; certificate_pem: string; encrypted_private_key: string }): Promise<LoadedCa> {
    const { ciphertext, iv, tag } = JSON.parse(row.encrypted_private_key);
    const der = Buffer.from(this.cryptoService.decryptAes256Gcm(ciphertext, iv, tag), 'base64');
    const privateKey = await crypto.webcrypto.subtle.importKey('pkcs8', der, ALG, false, ['sign']);
    return {
      cert: new x509.X509Certificate(row.certificate_pem),
      privateKey: privateKey as CryptoKey,
      nodeKey: crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }),
      publicId: row.public_id,
      tenantId: row.tenant_id,
    };
  }

  // ------------------------------------------------------------------ revocation

  /** CRL Distribution Point and OCSP address for certificates this CA signs. */
  private revocationExtensions(publicId: string): x509.Extension[] {
    const base = `${pkiBaseUrl()}/${publicId}`;
    return [
      new x509.CRLDistributionPointsExtension([`${base}/crl`], false),
      new x509.AuthorityInfoAccessExtension({ ocsp: [new x509.GeneralName('url', `${base}/ocsp`)], caIssuers: [new x509.GeneralName('url', `${base}/ca.crt`)] }, false),
    ];
  }

  /** Public CA lookup for the CRL/OCSP endpoints (no tenant context: these are unauthenticated). */
  private async loadByPublicId(publicId: string): Promise<LoadedCa | null> {
    if (!/^[0-9a-f]{24}$/.test(publicId)) return null;
    const row = await this.tenantContext.withSystemContext(async client =>
      (await client.query(`SELECT tenant_id, public_id, certificate_pem, encrypted_private_key FROM internal_cas WHERE public_id = $1`, [publicId])).rows[0],
    );
    return row ? this.decode(row) : null;
  }

  async caCertificateDer(publicId: string): Promise<Buffer | null> {
    const ca = await this.loadByPublicId(publicId);
    return ca ? Buffer.from(ca.cert.rawData) : null;
  }

  /** Revoked, unexpired certificates this CA signed: serial -> revocation details. */
  private async revokedBy(ca: LoadedCa, serial?: string): Promise<Map<string, { at: Date; reason: number }>> {
    const rows = await this.tenantContext.withSystemContext(async client =>
      (
        await client.query(
          `SELECT serial_number, certificate_pem, revoked_at, revocation_reason FROM certificates
            WHERE tenant_id = $1 AND status = 'REVOKED' AND certificate_pem IS NOT NULL AND serial_number IS NOT NULL
              AND (not_after IS NULL OR not_after > NOW() - INTERVAL '1 day')
              ${serial ? `AND ltrim(upper(serial_number), '0') = $2` : ''}`,
          serial ? [ca.tenantId, serial] : [ca.tenantId],
        )
      ).rows,
    );
    const out = new Map<string, { at: Date; reason: number }>();
    for (const r of rows) {
      try {
        if (new x509.X509Certificate(r.certificate_pem).issuer !== ca.cert.subject) continue;
      } catch {
        continue;
      }
      out.set(normSerial(r.serial_number), { at: new Date(r.revoked_at || Date.now()), reason: REASON_CODES[r.revocation_reason] ?? 0 });
    }
    return out;
  }

  private crlCache = new Map<string, { at: number; der: Buffer }>();

  /** DER-encoded CRL, signed by the CA, rebuilt at most once a minute. */
  async crl(publicId: string): Promise<Buffer | null> {
    const hit = this.crlCache.get(publicId);
    if (hit && Date.now() - hit.at < CRL_TTL_MS) return hit.der;
    const ca = await this.loadByPublicId(publicId);
    if (!ca) return null;
    const revoked = await this.revokedBy(ca);
    const now = new Date();
    const crl = await x509.X509CrlGenerator.create({
      issuer: ca.cert.subject,
      thisUpdate: now,
      nextUpdate: new Date(now.getTime() + CRL_VALIDITY_MS),
      signingKey: ca.privateKey,
      signingAlgorithm: ALG,
      entries: [...revoked].map(([serialNumber, r]) => ({ serialNumber, revocationDate: r.at, reason: r.reason as x509.X509CrlReason })),
      extensions: [
        await x509.AuthorityKeyIdentifierExtension.create(ca.cert, false),
        // CRL number: must only increase; seconds since epoch does.
        new x509.Extension('2.5.29.20', false, AsnConvert.serialize(new CRLNumber(Math.floor(now.getTime() / 1000)))),
      ],
    });
    const der = Buffer.from(crl.rawData);
    this.crlCache.set(publicId, { at: Date.now(), der });
    return der;
  }

  /** RFC 6960 OCSP responder, signed directly by the CA. */
  async ocsp(publicId: string, requestDer: Buffer): Promise<Buffer> {
    const fail = (status: ocsp.OCSPResponseStatus) => Buffer.from(AsnConvert.serialize(new ocsp.OCSPResponse({ responseStatus: status })));
    let req: ocsp.OCSPRequest;
    try {
      req = AsnConvert.parse(requestDer, ocsp.OCSPRequest);
    } catch {
      return fail(ocsp.OCSPResponseStatus.malformedRequest);
    }
    const ca = await this.loadByPublicId(publicId);
    if (!ca) return fail(ocsp.OCSPResponseStatus.unauthorized);
    const caAsn = AsnConvert.parse(ca.cert.rawData, AsnCertificate);
    const issuerName = Buffer.from(AsnConvert.serialize(caAsn.tbsCertificate.subject));
    const issuerKey = Buffer.from(caAsn.tbsCertificate.subjectPublicKeyInfo.subjectPublicKey);
    const now = new Date();
    const responses: ocsp.SingleResponse[] = [];
    for (const one of req.tbsRequest.requestList.slice(0, 10)) {
      const id = one.reqCert;
      const hash = OCSP_HASHES[id.hashAlgorithm.algorithm];
      const ours =
        !!hash &&
        crypto.createHash(hash).update(issuerName).digest().equals(Buffer.from(id.issuerNameHash.buffer)) &&
        crypto.createHash(hash).update(issuerKey).digest().equals(Buffer.from(id.issuerKeyHash.buffer));
      let certStatus: ocsp.CertStatus;
      if (!ours) {
        certStatus = new ocsp.CertStatus({ unknown: null });
      } else {
        const serial = normSerial(Buffer.from(id.serialNumber).toString('hex'));
        const revoked = (await this.revokedBy(ca, serial)).get(serial);
        if (revoked) {
          certStatus = new ocsp.CertStatus({
            revoked: new ocsp.RevokedInfo({ revocationTime: revoked.at, revocationReason: new CRLReason(revoked.reason as CRLReasons) }),
          });
        } else {
          const issued = await this.tenantContext.withSystemContext(async client =>
            (await client.query(`SELECT certificate_pem FROM certificates WHERE tenant_id = $1 AND ltrim(upper(serial_number), '0') = $2 AND certificate_pem IS NOT NULL LIMIT 5`, [ca.tenantId, serial])).rows,
          );
          const known = issued.some(r => {
            try {
              return new x509.X509Certificate(r.certificate_pem).issuer === ca.cert.subject;
            } catch {
              return false;
            }
          });
          certStatus = known ? new ocsp.CertStatus({ good: null }) : new ocsp.CertStatus({ unknown: null });
        }
      }
      responses.push(new ocsp.SingleResponse({ certID: id, certStatus, thisUpdate: now, nextUpdate: new Date(now.getTime() + OCSP_VALIDITY_MS) }));
    }
    const nonce = req.tbsRequest.requestExtensions?.find(e => e.extnID === ocsp.id_pkix_ocsp_nonce);
    const data = new ocsp.ResponseData({
      responderID: new ocsp.ResponderID({ byKey: new ocsp.KeyHash(crypto.createHash('sha1').update(issuerKey).digest()) }),
      producedAt: now,
      responses,
      responseExtensions: nonce ? [nonce] : undefined,
    });
    const tbs = Buffer.from(AsnConvert.serialize(data));
    const signature = crypto.sign('sha256', tbs, { key: ca.nodeKey, dsaEncoding: 'der' });
    const basic = new ocsp.BasicOCSPResponse({
      tbsResponseData: data,
      signatureAlgorithm: new AlgorithmIdentifier({ algorithm: ECDSA_SHA256_OID }),
      signature: signature.buffer.slice(signature.byteOffset, signature.byteOffset + signature.byteLength) as ArrayBuffer,
    });
    return Buffer.from(
      AsnConvert.serialize(
        new ocsp.OCSPResponse({
          responseStatus: ocsp.OCSPResponseStatus.successful,
          responseBytes: new ocsp.ResponseBytes({ responseType: ocsp.id_pkix_ocsp_basic, response: new OctetString(AsnConvert.serialize(basic)) }),
        }),
      ),
    );
  }

  /** Whether a stored certificate was signed by this tenant's internal CA. */
  async isIssuedByInternalCa(tenantId: string, certificatePem: string | null | undefined): Promise<boolean> {
    if (!certificatePem) return false;
    const exists = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT 1 FROM internal_cas WHERE tenant_id = $1`, [tenantId])).rows[0]);
    if (!exists) return false;
    try {
      const ca = await this.loadOrCreate(tenantId);
      return new x509.X509Certificate(certificatePem).issuer === ca.cert.subject;
    } catch {
      return false;
    }
  }

  /** Drops the cached CRL so a revocation shows at once on this instance. */
  async invalidateCrl(tenantId: string) {
    const row = await this.tenantContext.withSystemContext(c => c.query(`SELECT public_id FROM internal_cas WHERE tenant_id = $1`, [tenantId]));
    if (row.rows[0]) this.crlCache.delete(row.rows[0].public_id);
  }
}

