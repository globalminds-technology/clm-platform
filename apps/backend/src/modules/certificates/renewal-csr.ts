import { BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as x509 from '@peculiar/x509';
import { KeyAlgorithm } from '@clm/shared-types';

x509.cryptoProvider.set(crypto.webcrypto as any);

export interface CheckedCsr {
  pem: string;
  keyAlgorithm: KeyAlgorithm;
}

/** Refuses a CSR a CA would turn into a certificate that does not fit: broken, weak key, or other names. */
export async function checkRenewalCsr(csrPem: string, certNames: string[]): Promise<CheckedCsr> {
  if (/PRIVATE KEY/.test(csrPem)) throw new BadRequestException('This contains a private key. Keep the key on your server and paste only the CSR.');
  let csr: x509.Pkcs10CertificateRequest;
  let valid = false;
  try {
    csr = new x509.Pkcs10CertificateRequest(csrPem.trim());
    valid = await csr.verify();
  } catch {
    throw new BadRequestException('The CSR could not be read. Paste the whole text, including the BEGIN and END lines.');
  }
  if (!valid) throw new BadRequestException('The CSR signature is not valid. Create the CSR again.');

  const san = csr.extensions.find(e => e instanceof x509.SubjectAlternativeNameExtension) as x509.SubjectAlternativeNameExtension | undefined;
  const got = new Set([
    ...(san?.names.items.filter(n => n.type === 'dns').map(n => n.value.toLowerCase()) ?? []),
    ...csr.subjectName.getField('CN').map(n => n.toLowerCase()),
  ]);
  const want = new Set(certNames.map(n => n.toLowerCase()));
  if (got.size !== want.size || [...want].some(n => !got.has(n))) {
    throw new BadRequestException(`The CSR names (${[...got].join(', ') || 'none'}) must be the same as the certificate names (${[...want].join(', ')}).`);
  }
  return { pem: csr.toString('pem'), keyAlgorithm: keyAlgorithmOf(csr) };
}

function keyAlgorithmOf(csr: x509.Pkcs10CertificateRequest): KeyAlgorithm {
  const key = crypto.createPublicKey({ key: Buffer.from(csr.publicKey.rawData), format: 'der', type: 'spki' });
  const { modulusLength = 0, namedCurve } = key.asymmetricKeyDetails ?? {};
  if (key.asymmetricKeyType === 'rsa' && modulusLength >= 2048) return modulusLength >= 4096 ? KeyAlgorithm.RSA_4096 : KeyAlgorithm.RSA_2048;
  if (namedCurve === 'prime256v1') return KeyAlgorithm.ECDSA_P256;
  if (namedCurve === 'secp384r1') return KeyAlgorithm.ECDSA_P384;
  throw new BadRequestException('The CSR key must be RSA (2048 bits or more), ECDSA P-256 or ECDSA P-384.');
}

/** True when the certificate was issued for the key that made the CSR. */
export function certificateFitsCsr(certificatePem: string, csrPem: string): boolean {
  const issued = new crypto.X509Certificate(certificatePem).publicKey.export({ type: 'spki', format: 'der' });
  return issued.equals(Buffer.from(new x509.Pkcs10CertificateRequest(csrPem).publicKey.rawData));
}
