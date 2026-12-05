export interface ParsedX509Info {
  commonName?: string;
  issuer?: string;
  sans: string[];
  notBefore?: string;
  notAfter?: string;
  sha256: string;
  fingerprintSha256: string;
}

interface DerNode {
  tag: number;
  headerLen: number;
  length: number;
  valueStart: number;
  end: number;
}

function readDerNode(bytes: Uint8Array, offset: number): DerNode | null {
  if (offset >= bytes.length) return null;
  const tag = bytes[offset]!;
  if (offset + 1 >= bytes.length) return null;
  const lenByte = bytes[offset + 1]!;
  let length = 0;
  let headerLen = 2;

  if ((lenByte & 0x80) === 0) {
    length = lenByte;
  } else {
    const numBytes = lenByte & 0x7f;
    if (numBytes === 0 || offset + 2 + numBytes > bytes.length) return null;
    for (let i = 0; i < numBytes; i++) {
      length = (length << 8) | bytes[offset + 2 + i]!;
    }
    headerLen = 2 + numBytes;
  }

  const valueStart = offset + headerLen;
  const end = Math.min(bytes.length, valueStart + length);
  return { tag, headerLen, length, valueStart, end };
}

function listChildren(bytes: Uint8Array, start: number, end: number): DerNode[] {
  const nodes: DerNode[] = [];
  let cursor = start;
  while (cursor < end) {
    const node = readDerNode(bytes, cursor);
    if (!node || node.end <= cursor) break;
    nodes.push(node);
    cursor = node.end;
  }
  return nodes;
}

function decodeOid(bytes: Uint8Array, start: number, end: number): string {
  if (start >= end) return '';
  const first = bytes[start]!;
  const parts = [Math.floor(first / 40), first % 40];
  let value = 0;
  for (let i = start + 1; i < end; i++) {
    const b = bytes[i]!;
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) {
      parts.push(value);
      value = 0;
    }
  }
  return parts.join('.');
}

function decodeString(bytes: Uint8Array, start: number, end: number): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(start, end)).trim();
}

function parseAsn1Time(bytes: Uint8Array, node: DerNode): string | undefined {
  const raw = decodeString(bytes, node.valueStart, node.end);
  // UTCTime: YYMMDDHHMMSSZ, GeneralizedTime: YYYYMMDDHHMMSSZ
  const utcMatch = raw.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/);
  if (utcMatch) {
    const yy = Number(utcMatch[1]);
    const year = yy >= 50 ? 1900 + yy : 2000 + yy;
    return new Date(
      Date.UTC(
        year,
        Number(utcMatch[2]) - 1,
        Number(utcMatch[3]),
        Number(utcMatch[4]),
        Number(utcMatch[5]),
        Number(utcMatch[6]),
      ),
    ).toISOString();
  }
  const genMatch = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/);
  if (genMatch) {
    return new Date(
      Date.UTC(
        Number(genMatch[1]),
        Number(genMatch[2]) - 1,
        Number(genMatch[3]),
        Number(genMatch[4]),
        Number(genMatch[5]),
        Number(genMatch[6]),
      ),
    ).toISOString();
  }
  return undefined;
}

function extractRdnMap(bytes: Uint8Array, nameNode: DerNode): Record<string, string> {
  const result: Record<string, string> = {};
  const sets = listChildren(bytes, nameNode.valueStart, nameNode.end);
  for (const s of sets) {
    const seqs = listChildren(bytes, s.valueStart, s.end);
    for (const seq of seqs) {
      const pair = listChildren(bytes, seq.valueStart, seq.end);
      if (pair.length >= 2) {
        const oid = decodeOid(bytes, pair[0]!.valueStart, pair[0]!.end);
        const val = decodeString(bytes, pair[1]!.valueStart, pair[1]!.end);
        result[oid] = val;
      }
    }
  }
  return result;
}

export async function parsePemCertificate(pem: string): Promise<ParsedX509Info | null> {
  const match = pem.match(/-----BEGIN CERTIFICATE-----\s*([\s\S]+?)\s*-----END CERTIFICATE-----/);
  if (!match?.[1]) return null;

  const b64 = match[1].replace(/\s+/g, '');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }

  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  const fingerprintSha256 = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const root = readDerNode(bytes, 0);
  if (!root) return { sans: [], sha256: fingerprintSha256, fingerprintSha256 };

  const certChildren = listChildren(bytes, root.valueStart, root.end);
  const tbs = certChildren[0];
  if (!tbs) return { sans: [], sha256: fingerprintSha256, fingerprintSha256 };

  const tbsChildren = listChildren(bytes, tbs.valueStart, tbs.end);
  // If version [0] explicit tag (0xa0) is present, offset indices by 1
  const hasVersion = tbsChildren[0]?.tag === 0xa0;
  const idxOffset = hasVersion ? 1 : 0;

  const issuerNode = tbsChildren[2 + idxOffset];
  const validityNode = tbsChildren[3 + idxOffset];
  const subjectNode = tbsChildren[4 + idxOffset];

  const issuerMap = issuerNode ? extractRdnMap(bytes, issuerNode) : {};
  const subjectMap = subjectNode ? extractRdnMap(bytes, subjectNode) : {};

  let notBefore: string | undefined;
  let notAfter: string | undefined;
  if (validityNode) {
    const times = listChildren(bytes, validityNode.valueStart, validityNode.end);
    if (times[0]) notBefore = parseAsn1Time(bytes, times[0]);
    if (times[1]) notAfter = parseAsn1Time(bytes, times[1]);
  }

  // Extract SANs (OID 2.5.29.17) from extensions [3] (0xa3)
  const sans: string[] = [];
  const extWrapper = tbsChildren.find((n) => n.tag === 0xa3);
  if (extWrapper) {
    const extSeq = listChildren(bytes, extWrapper.valueStart, extWrapper.end)[0];
    if (extSeq) {
      const exts = listChildren(bytes, extSeq.valueStart, extSeq.end);
      for (const ext of exts) {
        const parts = listChildren(bytes, ext.valueStart, ext.end);
        const oidNode = parts[0];
        if (!oidNode) continue;
        const oid = decodeOid(bytes, oidNode.valueStart, oidNode.end);
        if (oid === '2.5.29.17') {
          const octetNode = parts[parts.length - 1];
          if (octetNode) {
            const sanSeq = listChildren(bytes, octetNode.valueStart, octetNode.end)[0];
            if (sanSeq) {
              const sanEntries = listChildren(bytes, sanSeq.valueStart, sanSeq.end);
              for (const entry of sanEntries) {
                if (entry.tag === 0x82) {
                  // dNSName
                  sans.push(decodeString(bytes, entry.valueStart, entry.end));
                }
              }
            }
          }
        }
      }
    }
  }

  const commonName = subjectMap['2.5.4.3'] || sans[0];
  const issuer = issuerMap['2.5.4.10'] || issuerMap['2.5.4.3'];

  return {
    commonName,
    issuer,
    sans,
    notBefore,
    notAfter,
    sha256: fingerprintSha256,
    fingerprintSha256,
  };
}

export const parseCertificatePem = parsePemCertificate;
