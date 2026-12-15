import { BadRequestException } from '@nestjs/common';
import * as dns from 'dns/promises';
import * as net from 'net';

/** Outbound webhooks must be public HTTPS endpoints (no SSRF into private networks). */
export async function assertPublicHttps(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BadRequestException('Webhook URL is invalid');
  }
  if (u.protocol !== 'https:') throw new BadRequestException('Webhook URL must use https://');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map(a => a.address);
  if (!addrs.length) throw new BadRequestException('Webhook host does not resolve');
  for (const a of addrs) {
    if (isPrivateAddress(a)) throw new BadRequestException('Webhook URL must not point to a private or local address');
  }
  return u;
}

export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l.startsWith('::ffff:')) return isPrivateAddress(l.slice(7));
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number) as [number, number];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export type ChatKind = 'SLACK' | 'TEAMS';

/**
 * Which chat service a webhook URL belongs to, by host. Only these hosts are
 * accepted, so the alert settings cannot be used to make the platform call
 * arbitrary servers.
 *  - Slack incoming webhooks: hooks.slack.com
 *  - Teams: classic connectors (*.webhook.office.com) and Workflows
 *    (*.logic.azure.com, *.environment.api.powerplatform.com)
 */
export function chatKind(raw: string): ChatKind | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const h = u.hostname.toLowerCase();
  if (h === 'hooks.slack.com') return 'SLACK';
  if (h.endsWith('.webhook.office.com') || h.endsWith('.logic.azure.com') || h.endsWith('.environment.api.powerplatform.com')) return 'TEAMS';
  return null;
}

/** Validates a Slack/Teams webhook for saving. Empty string clears it. */
export async function validateChatWebhook(raw: string): Promise<string> {
  const url = raw.trim();
  if (!url) return '';
  if (url.length > 1024) throw new BadRequestException('Webhook URL is too long');
  if (!chatKind(url)) {
    throw new BadRequestException('Use a Slack incoming webhook (https://hooks.slack.com/...) or a Microsoft Teams webhook (webhook.office.com or a Teams Workflows URL)');
  }
  await assertPublicHttps(url);
  return url;
}

export interface ChatMessage {
  title: string;
  lines: string[];
  link?: { label: string; url: string };
}

/** Posts a message to a Slack or Teams webhook. Throws when the service does not accept it. */
export async function postChatMessage(url: string, msg: ChatMessage): Promise<void> {
  const kind = chatKind(url);
  if (!kind) throw new Error('Unsupported webhook URL');
  await assertPublicHttps(url);
  const text = [`*${msg.title}*`, ...msg.lines, msg.link ? `<${msg.link.url}|${msg.link.label}>` : ''].filter(Boolean).join('\n');
  const body =
    kind === 'SLACK'
      ? { text }
      : url.includes('webhook.office.com')
        ? { text: [`**${msg.title}**`, ...msg.lines, msg.link ? `[${msg.link.label}](${msg.link.url})` : ''].filter(Boolean).join('\n\n') }
        : {
            type: 'message',
            attachments: [
              {
                contentType: 'application/vnd.microsoft.card.adaptive',
                content: {
                  $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
                  type: 'AdaptiveCard',
                  version: '1.4',
                  body: [
                    { type: 'TextBlock', text: msg.title, weight: 'Bolder', size: 'Medium', wrap: true },
                    ...msg.lines.map(l => ({ type: 'TextBlock', text: l, wrap: true, spacing: 'Small' })),
                  ],
                  actions: msg.link ? [{ type: 'Action.OpenUrl', title: msg.link.label, url: msg.link.url }] : [],
                },
              },
            ],
          };
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${kind === 'SLACK' ? 'Slack' : 'Teams'} answered ${res.status}`);
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;

/** Parses a comma/semicolon separated recipient list (max 5). Throws on an invalid address. */
export function parseRecipients(raw: string | null | undefined): string[] {
  const list = String(raw || '')
    .split(/[,;\s]+/)
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  const unique = [...new Set(list)];
  for (const e of unique) if (!EMAIL_RE.test(e) || e.length > 254) throw new BadRequestException(`Invalid email address: ${e}`);
  if (unique.length > 5) throw new BadRequestException('Use at most 5 alert recipients (a team mailbox works well)');
  return unique;
}
