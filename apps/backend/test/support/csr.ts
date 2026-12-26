import { webcrypto, X509Certificate } from 'crypto';
import { Pkcs10CertificateRequestGenerator, SubjectAlternativeNameExtension } from '@peculiar/x509';

/** What the owner does on their own server: the key never reaches the API. */
export async function makeCsr(names: string[]) {
  const alg = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
  const keys = (await webcrypto.subtle.generateKey(alg, true, ['sign', 'verify'])) as any;
  const csr = await Pkcs10CertificateRequestGenerator.create({
    name: `CN=${names[0]}`, keys, signingAlgorithm: alg,
    extensions: [new SubjectAlternativeNameExtension(names.map(value => ({ type: 'dns' as const, value })))],
  });
  return { pem: csr.toString('pem'), spki: Buffer.from(await webcrypto.subtle.exportKey('spki', keys.publicKey)).toString('hex') };
}

/** The public key of a certificate, to compare with makeCsr().spki. */
export const spkiOf = (certificatePem: string) => new X509Certificate(certificatePem).publicKey.export({ format: 'der', type: 'spki' }).toString('hex');
