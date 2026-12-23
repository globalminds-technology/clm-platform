import * as fs from 'fs';
import * as path from 'path';

/**
 * Serves the substation program (and its .sha256) from the backend, so a customer's server
 * never needs GitHub access. The files come from, in order:
 *   1. a private GitHub release: SUBSTATION_RELEASE_REPO=owner/repo, SUBSTATION_RELEASE_TAG=substation-v2.0.0,
 *      SUBSTATION_RELEASE_TOKEN=<read-only token with Contents: read on that repo>
 *   2. a local folder: SUBSTATION_RELEASE_DIR (for development)
 * The programs hold no secrets; the installer still checks each against its SHA-256.
 */
const ALLOWED = /^clm-substation-(linux-(amd64|arm64)|windows-amd64\.exe)(\.sha256)?$/;
const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; buf: Buffer }>();

export function isSubstationAsset(name: string): boolean {
  return ALLOWED.test(name);
}

/** True when the backend can serve the programs itself. */
export function substationReleaseConfigured(): boolean {
  const e = process.env;
  return !!((e.SUBSTATION_RELEASE_REPO && e.SUBSTATION_RELEASE_TAG && e.SUBSTATION_RELEASE_TOKEN) || e.SUBSTATION_RELEASE_DIR);
}

async function gh(url: string, token: string, accept: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: accept, 'User-Agent': 'certflow-backend', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(60_000),
    redirect: 'follow', // GitHub answers with a signed storage address; fetch drops the token on that hop
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res;
}

/** Returns the file, or null when it does not exist in the configured release. Throws if the source is unreachable. */
export async function loadSubstationAsset(name: string): Promise<Buffer | null> {
  if (!isSubstationAsset(name)) return null;
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.buf;

  const { SUBSTATION_RELEASE_REPO: repo, SUBSTATION_RELEASE_TAG: tag, SUBSTATION_RELEASE_TOKEN: token, SUBSTATION_RELEASE_DIR: dir } = process.env;
  let buf: Buffer | null = null;
  if (repo && tag && token) {
    const rel = (await (await gh(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, token, 'application/vnd.github+json')).json()) as {
      assets?: { id: number; name: string }[];
    };
    const asset = rel.assets?.find(a => a.name === name);
    if (asset) buf = Buffer.from(await (await gh(`https://api.github.com/repos/${repo}/releases/assets/${asset.id}`, token, 'application/octet-stream')).arrayBuffer());
  } else if (dir) {
    const p = path.join(path.resolve(dir), name); // name is whitelisted above: no path separators
    if (fs.existsSync(p)) buf = fs.readFileSync(p);
  }
  if (buf) cache.set(name, { at: Date.now(), buf });
  return buf;
}
