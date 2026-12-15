import * as crypto from 'crypto';

export const IMPORT_KEY_SCHEME = 'X25519-HKDF-SHA256-A256GCM';

export interface WrappedKey {
  keyId: string;
  scheme: string;
  ephemeralPublicKey: string;
  nonce: string;
  ciphertext: string;
}

/** Same string as protocol.ImportKeyInfo in packages/gateway-protocol. */
export const importKeyInfo = (gatewayId: string, keyId: string) => `clm-import-key-v1|${gatewayId}|${keyId}`;

/**
 * Encrypts a private key for one substation: X25519(ephemeral, substation KEK) ->
 * HKDF-SHA256 -> AES-256-GCM with the keyId as additional data. Only the substation
 * holding the KEK private key can decrypt it; the hub and the control plane cannot.
 */
export function wrapKeyForSubstation(privateKeyPem: string, kekPublicKeyB64: string, gatewayId: string, keyId: string): WrappedKey {
  const raw = Buffer.from(kekPublicKeyB64, 'base64');
  if (raw.length !== 32) throw new Error('substation key-encryption key is invalid');
  const recipient = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: raw.toString('base64url') }, format: 'jwk' });
  const eph = crypto.generateKeyPairSync('x25519');
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: recipient });
  const key = Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.alloc(32), importKeyInfo(gatewayId, keyId), 32));
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(keyId, 'utf8'));
  const ct = Buffer.concat([cipher.update(privateKeyPem, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  const ephRaw = Buffer.from(eph.publicKey.export({ format: 'jwk' }).x as string, 'base64url');
  key.fill(0);
  return {
    keyId,
    scheme: IMPORT_KEY_SCHEME,
    ephemeralPublicKey: ephRaw.toString('base64'),
    nonce: nonce.toString('base64'),
    ciphertext: ct.toString('base64'),
  };
}
