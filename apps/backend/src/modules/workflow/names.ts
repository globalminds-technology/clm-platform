const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

export const normalizeName = (n: string) => String(n || '').trim().toLowerCase().replace(/\.$/, '');

/** RFC 1123 host name; a single leading "*." label is allowed when wildcard is true. */
export function isValidDnsName(name: string, wildcard: boolean): boolean {
  const n = normalizeName(name);
  if (!n || n.length > 253) return false;
  const labels = n.split('.');
  if (labels.length < 2) return false;
  return labels.every((l, i) => (i === 0 && wildcard && l === '*') || LABEL.test(l));
}

export const isWildcard = (n: string) => normalizeName(n).startsWith('*.');

/** Base name used for product lookup: "*.shop.acme.com" -> "shop.acme.com". */
export const baseName = (n: string) => normalizeName(n).replace(/^\*\./, '');

export const INTERNAL_SUFFIXES = ['.internal', '.local', '.lan', '.corp', '.home.arpa'];
export const isInternalName = (n: string) => INTERNAL_SUFFIXES.some(s => baseName(n).endsWith(s));

/** File-system safe form of a name: "*.shop.acme.com" -> "wildcard.shop.acme.com". */
export const safeFileName = (n: string) => normalizeName(n).replace(/^\*\./, 'wildcard.').replace(/[^a-z0-9.-]/g, '_');
