import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import * as x509 from '@peculiar/x509';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { CryptoService } from '../../shared/crypto/crypto.service';

x509.cryptoProvider.set(crypto.webcrypto as any);
type CryptoKey = crypto.webcrypto.CryptoKey;
type CryptoKeyPair = crypto.webcrypto.CryptoKeyPair;

const ALG = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
const CA_VALIDITY_YEARS = 10;
export const INTERNAL_CERT_VALIDITY_DAYS = 90;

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

  private async loadOrCreate(tenantId: string): Promise<{ cert: x509.X509Certificate; privateKey: CryptoKey }> {
    const existing = await this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(`SELECT certificate_pem, encrypted_private_key FROM internal_cas WHERE tenant_id = $1`, [tenantId]);
      return res.rows[0];
    });
    if (existing) return this.decode(existing.certificate_pem, existing.encrypted_private_key);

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
      return (await client.query(`SELECT certificate_pem, encrypted_private_key FROM internal_cas WHERE tenant_id = $1`, [tenantId])).rows[0];
    });
    this.logger.log(`Internal CA ready for tenant ${tenantId}`);
    return this.decode(row.certificate_pem, row.encrypted_private_key);
  }

  private async decode(certPem: string, encryptedKey: string) {
    const { ciphertext, iv, tag } = JSON.parse(encryptedKey);
    const der = Buffer.from(this.cryptoService.decryptAes256Gcm(ciphertext, iv, tag), 'base64');
    const privateKey = await crypto.webcrypto.subtle.importKey('pkcs8', der, ALG, false, ['sign']);
    return { cert: new x509.X509Certificate(certPem), privateKey: privateKey as CryptoKey };
  }
}
