import * as crypto from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { KeyAlgorithm } from '@clm/shared-types';

export interface ParsedCertificate {
  subjectCommonName: string | null;
  issuer: string;
  serialNumber: string;
  fingerprintSha256: string;
  notBefore: string;
  notAfter: string;
  sans: string[];
  keyAlgorithm: KeyAlgorithm | null;
}

/** Extracts the leaf (first) certificate from a PEM bundle. */
export function leafPem(pem: string): string {
  const match = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/);
  if (!match) throw new BadRequestException('certificatePem does not contain a PEM certificate');
  return match[0];
}

/** Node gives no value at all for an empty name; some public CAs leave the subject empty and use only the SANs. */
function rdnValue(dn: string | undefined, key: string): string | null {
  const line = (dn || '').split('\n').find(l => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1) : null;
}

/**
 * Parses real certificate material. All derived fields come from the certificate
 * itself; nothing is invented. Throws 400 if the PEM is not a valid X.509 certificate.
 */
export function parseCertificatePem(pem: string): ParsedCertificate {
  let x509: crypto.X509Certificate;
  try {
    x509 = new crypto.X509Certificate(leafPem(pem));
  } catch (err: any) {
    if (err instanceof BadRequestException) throw err;
    throw new BadRequestException(`certificatePem is not a valid X.509 certificate: ${err.message}`);
  }

  const sans = (x509.subjectAltName || '')
    .split(',')
    .map(s => s.trim())
    .filter(s => /^DNS:/i.test(s))
    .map(s => s.replace(/^DNS:/i, ''));

  let keyAlgorithm: KeyAlgorithm | null = null;
  const key = x509.publicKey;
  if (key.asymmetricKeyType === 'rsa') {
    const bits = key.asymmetricKeyDetails?.modulusLength;
    keyAlgorithm = bits === 4096 ? KeyAlgorithm.RSA_4096 : bits === 2048 ? KeyAlgorithm.RSA_2048 : null;
  } else if (key.asymmetricKeyType === 'ec') {
    const curve = key.asymmetricKeyDetails?.namedCurve;
    keyAlgorithm =
      curve === 'prime256v1' ? KeyAlgorithm.ECDSA_P256 : curve === 'secp384r1' ? KeyAlgorithm.ECDSA_P384 : null;
  }

  return {
    subjectCommonName: rdnValue(x509.subject, 'CN'),
    issuer: rdnValue(x509.issuer, 'CN') || rdnValue(x509.issuer, 'O') || (x509.issuer || 'Unknown').replace(/\n/g, ', '),
    serialNumber: x509.serialNumber,
    fingerprintSha256: x509.fingerprint256.replace(/:/g, '').toLowerCase(),
    notBefore: new Date(x509.validFrom).toISOString(),
    notAfter: new Date(x509.validTo).toISOString(),
    sans,
    keyAlgorithm,
  };
}

/** Days until expiry, or null when the expiry date is not known yet. */
export function daysUntil(notAfter: string | Date | null | undefined): number | null {
  if (!notAfter) return null;
  return Math.max(0, Math.ceil((new Date(notAfter).getTime() - Date.now()) / 86_400_000));
}
