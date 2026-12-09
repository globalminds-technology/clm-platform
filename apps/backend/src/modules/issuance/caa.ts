import { promises as dns } from 'dns';

/** RFC 8659: find the closest CAA RRset walking up the tree; check "issue"/"issuewild". */
export async function caaAllows(name: string, caDomains: string[], wildcard: boolean): Promise<{ allowed: boolean; definitive: boolean; detail: string }> {
  const labels = name.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const n = labels.slice(i).join('.');
    let records: any[];
    try {
      records = await Promise.race([
        dns.resolveCaa(n),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
      ]);
    } catch (e: any) {
      if (e.code === 'ENODATA' || e.code === 'ENOTFOUND') continue;
      return { allowed: false, definitive: false, detail: `CAA lookup for ${n} failed (${e.code || e.message}); checked again at issuance` };
    }
    if (!records.length) continue;
    const tag = wildcard && records.some(r => r.issuewild !== undefined) ? 'issuewild' : 'issue';
    const values = records.filter(r => r[tag] !== undefined).map(r => (String(r[tag]).split(';')[0] ?? '').trim().toLowerCase());
    if (!values.length) continue;
    const ok = values.some(v => caDomains.includes(v));
    return { allowed: ok, definitive: true, detail: ok ? `CAA at ${n} allows ${values.join(', ')}` : `CAA at ${n} only allows ${values.join(', ') || 'no CA'}` };
  }
  return { allowed: true, definitive: true, detail: 'No CAA records (any CA may issue)' };
}
