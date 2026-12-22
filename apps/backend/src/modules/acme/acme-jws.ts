import * as crypto from 'crypto';

/** RFC 8555 problem document thrown by the ACME server. */
export class AcmeProblem extends Error {
  constructor(
    public readonly type: string,
    public readonly detail: string,
    public readonly status = 400,
    public readonly subproblems?: { type: string; detail: string; identifier?: { type: string; value: string } }[],
  ) {
    super(detail);
  }
  toJSON() {
    return { type: `urn:ietf:params:acme:error:${this.type}`, detail: this.detail, status: this.status, ...(this.subproblems ? { subproblems: this.subproblems } : {}) };
  }
}

export const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export const fromB64u = (s: string) => Buffer.from(String(s || ''), 'base64url');

export interface FlattenedJws {
  protected: string;
  payload: string;
  signature: string;
}

export interface JwsHeader {
  alg: string;
  nonce?: string;
  url?: string;
  jwk?: crypto.JsonWebKey;
  kid?: string;
}

/** RFC 7638 JWK thumbprint (SHA-256, base64url). */
export function jwkThumbprint(jwk: crypto.JsonWebKey): string {
  let members: Record<string, unknown>;
  if (jwk.kty === 'EC') members = { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y };
  else if (jwk.kty === 'RSA') members = { e: jwk.e, kty: jwk.kty, n: jwk.n };
  else if (jwk.kty === 'OKP') members = { crv: jwk.crv, kty: jwk.kty, x: jwk.x };
  else throw new AcmeProblem('badPublicKey', `Unsupported key type ${jwk.kty}`);
  return b64u(crypto.createHash('sha256').update(JSON.stringify(members)).digest());
}

/** Only the public members of a JWK. */
export function publicJwk(jwk: any): crypto.JsonWebKey {
  if (jwk?.kty === 'EC') return { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y };
  if (jwk?.kty === 'RSA') return { kty: 'RSA', n: jwk.n, e: jwk.e };
  if (jwk?.kty === 'OKP') return { kty: 'OKP', crv: jwk.crv, x: jwk.x };
  throw new AcmeProblem('badPublicKey', 'Unsupported or missing JWK');
}

export function parseJws(body: any): { jws: FlattenedJws; header: JwsHeader; payload: any; postAsGet: boolean } {
  if (!body || typeof body.protected !== 'string' || typeof body.payload !== 'string' || typeof body.signature !== 'string') {
    throw new AcmeProblem('malformed', 'Request body must be a flattened JWS (application/jose+json)');
  }
  let header: JwsHeader;
  try {
    header = JSON.parse(fromB64u(body.protected).toString('utf8'));
  } catch {
    throw new AcmeProblem('malformed', 'JWS protected header is not valid JSON');
  }
  if (!header.alg || header.alg === 'none' || header.alg.startsWith('HS')) throw new AcmeProblem('badSignatureAlgorithm', `Algorithm ${header.alg} is not allowed`);
  if (!!header.jwk === !!header.kid) throw new AcmeProblem('malformed', 'Exactly one of "jwk" and "kid" is required');
  const postAsGet = body.payload === '';
  let payload: any = null;
  if (!postAsGet) {
    try {
      payload = JSON.parse(fromB64u(body.payload).toString('utf8'));
    } catch {
      throw new AcmeProblem('malformed', 'JWS payload is not valid JSON');
    }
  }
  return { jws: body, header, payload, postAsGet };
}

/** Verifies the JWS signature with the given public JWK (ES256/384/512, RS256, EdDSA). */
export function verifyJws(jws: FlattenedJws, alg: string, jwk: crypto.JsonWebKey) {
  let key: crypto.KeyObject;
  try {
    key = crypto.createPublicKey({ key: publicJwk(jwk) as any, format: 'jwk' });
  } catch {
    throw new AcmeProblem('badPublicKey', 'The JWK could not be loaded');
  }
  const data = Buffer.from(`${jws.protected}.${jws.payload}`);
  const sig = fromB64u(jws.signature);
  let ok = false;
  switch (alg) {
    case 'ES256':
    case 'ES384':
    case 'ES512': {
      const expected = { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' }[alg];
      if (jwk.crv !== expected) throw new AcmeProblem('badSignatureAlgorithm', `${alg} requires curve ${expected}`);
      ok = crypto.verify(`sha${alg.slice(2)}`, data, { key, dsaEncoding: 'ieee-p1363' }, sig);
      break;
    }
    case 'RS256':
      if ((key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new AcmeProblem('badPublicKey', 'RSA keys must be at least 2048 bits');
      ok = crypto.verify('sha256', data, key, sig);
      break;
    case 'EdDSA':
      ok = crypto.verify(null, data, key, sig);
      break;
    default:
      throw new AcmeProblem('badSignatureAlgorithm', `Algorithm ${alg} is not supported (ES256, ES384, ES512, RS256, EdDSA)`);
  }
  if (!ok) throw new AcmeProblem('malformed', 'JWS signature is invalid', 403);
}

/** RFC 8555 7.3.4 external account binding: HS256 JWS over the account JWK, keyed by the EAB HMAC. */
export function verifyEab(eab: any, accountJwk: crypto.JsonWebKey, newAccountUrl: string, hmacKey: (kid: string) => Promise<Buffer | null>) {
  return (async () => {
    if (!eab?.protected || typeof eab.payload !== 'string' || !eab.signature) throw new AcmeProblem('malformed', 'externalAccountBinding must be a flattened JWS');
    let h: any;
    try {
      h = JSON.parse(fromB64u(eab.protected).toString('utf8'));
    } catch {
      throw new AcmeProblem('malformed', 'externalAccountBinding header is not valid JSON');
    }
    if (!['HS256', 'HS384', 'HS512'].includes(h.alg)) throw new AcmeProblem('badSignatureAlgorithm', 'externalAccountBinding must use HS256/384/512');
    if (h.nonce !== undefined) throw new AcmeProblem('malformed', 'externalAccountBinding must not carry a nonce');
    if (h.url !== newAccountUrl) throw new AcmeProblem('unauthorized', 'externalAccountBinding url does not match newAccount');
    const key = await hmacKey(String(h.kid || ''));
    if (!key) throw new AcmeProblem('unauthorized', 'Unknown or revoked external account key');
    const mac = crypto.createHmac(`sha${h.alg.slice(2)}`, key).update(`${eab.protected}.${eab.payload}`).digest();
    const sig = fromB64u(eab.signature);
    if (mac.length !== sig.length || !crypto.timingSafeEqual(mac, sig)) throw new AcmeProblem('unauthorized', 'externalAccountBinding signature is invalid');
    let inner: any;
    try {
      inner = JSON.parse(fromB64u(eab.payload).toString('utf8'));
    } catch {
      throw new AcmeProblem('malformed', 'externalAccountBinding payload is not a JWK');
    }
    if (jwkThumbprint(publicJwk(inner)) !== jwkThumbprint(accountJwk)) throw new AcmeProblem('unauthorized', 'externalAccountBinding does not bind the account key');
    return String(h.kid);
  })();
}
