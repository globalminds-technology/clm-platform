import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, RefreshCw, Download, Send } from 'lucide-react';
import { toast } from '@clm/ui';
import type { SecurityAlert, SecurityOverview, SecuritySeverity } from '@clm/shared-types';
import { api, API_BASE_URL } from '../../config/api';

const card = 'bg-white rounded-2xl border border-slate-200 p-5';
const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50';
const input = 'w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white';
const fail = (t: string) => (e: any) => toast.error(t, e?.message || 'Request failed');
const SEV_STYLE: Record<string, string> = {
  CRITICAL: 'bg-red-600 text-white',
  HIGH: 'bg-red-100 text-red-800',
  MEDIUM: 'bg-amber-100 text-amber-800',
  LOW: 'bg-sky-100 text-sky-800',
  INFO: 'bg-slate-100 text-slate-600',
};
const Sev: React.FC<{ s: string }> = ({ s }) => <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${SEV_STYLE[s] || ''}`}>{s}</span>;
const when = (d: string) => new Date(d).toLocaleString();

/**
 * SOC view. Tenant mode: the organization's security events, anomaly alerts, log integrity
 * and SIEM forwarding. Owner mode: alerts and events across all tenants.
 */
export const SecurityPanel: React.FC<{ mode: 'tenant' | 'owner' }> = ({ mode }) => {
  const owner = mode === 'owner';
  const [o, setO] = useState<SecurityOverview | null>(null);
  const [filter, setFilter] = useState('');
  const load = useCallback(() => (owner ? api.security.ownerOverview() : api.security.overview()).then(setO).catch(fail('Could not load security data')), [owner]);
  useEffect(() => {
    load();
  }, [load]);

  const setAlert = (a: SecurityAlert, status: SecurityAlert['status']) =>
    (owner ? api.security.ownerUpdateAlert(a.id, status) : api.security.updateAlert(a.id, status)).then(load).catch(fail('Could not update the alert'));

  const verify = () =>
    api.security
      .verify()
      .then((v) =>
        v.ok ? toast.success('Log integrity OK', `${v.checked} events verified`) : toast.error('Log integrity broken', `First bad event ${v.brokenAt?.id} at ${v.brokenAt?.occurredAt}`),
      )
      .catch(fail('Verification failed'));

  const exportCef = async () => {
    try {
      const token = localStorage.getItem('clm_tenant_jwt') || localStorage.getItem('clm_access_token') || '';
      const res = await fetch(`${API_BASE_URL.replace(/\/$/, '')}/${owner ? 'admin/security' : 'security'}/events?format=cef&limit=10000`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'certflow-security-events.cef';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      fail('Export failed')(e);
    }
  };

  if (!o) return <p className="text-xs text-slate-500">Loading security data...</p>;
  const events = filter ? o.events.filter((e) => e.category === filter) : o.events;
  const c = o.counts24h;
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-red-600" /> {owner ? 'Security operations (all tenants)' : 'Security'}
          </h2>
          <p className="text-xs text-slate-500">
            Sign-ins, permission denials, admin and key changes, substation rollbacks. Append-only, hash-chained, checked daily.
          </p>
        </div>
        <div className="flex gap-2">
          {!owner && (
            <button className={`${btn} bg-slate-100`} onClick={verify}>
              <ShieldCheck className="h-3.5 w-3.5" /> Verify log
            </button>
          )}
          <button className={`${btn} bg-slate-100`} onClick={exportCef}>
            <Download className="h-3.5 w-3.5" /> Export CEF
          </button>
          <button className={`${btn} bg-slate-100`} onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid md:grid-cols-5 gap-3">
        {[
          ['Open alerts', o.openAlerts],
          ['High / critical (24h)', (c.HIGH || 0) + (c.CRITICAL || 0)],
          ['Medium (24h)', c.MEDIUM || 0],
          ['Low (24h)', c.LOW || 0],
          ['Info (24h)', c.INFO || 0],
        ].map(([k, v]) => (
          <div key={k as string} className={card}>
            <p className="text-[11px] text-slate-500">{k}</p>
            <p className="text-2xl font-bold">{v}</p>
          </div>
        ))}
      </div>

      <div className={card}>
        <h3 className="text-sm font-bold mb-2">Alerts</h3>
        <table className="w-full text-xs">
          <tbody>
            {o.alerts.map((a) => (
              <tr key={a.id} className={`border-t border-slate-100 align-top ${a.status === 'RESOLVED' ? 'opacity-50' : ''}`}>
                <td className="py-1.5 w-20">
                  <Sev s={a.severity} />
                </td>
                <td>
                  <div className="font-semibold">{a.title}</div>
                  <div className="text-slate-500">
                    {a.rule} · {a.eventCount}× · last {when(a.lastSeenAt)}
                    {owner && ` · ${a.tenantName || 'platform'}`}
                  </div>
                </td>
                <td>{a.status}</td>
                <td className="text-right whitespace-nowrap space-x-1">
                  {a.status === 'OPEN' && (
                    <button className={`${btn} bg-slate-100`} onClick={() => setAlert(a, 'ACKNOWLEDGED')}>
                      Acknowledge
                    </button>
                  )}
                  {a.status !== 'RESOLVED' && (
                    <button className={`${btn} bg-emerald-50 text-emerald-700`} onClick={() => setAlert(a, 'RESOLVED')}>
                      Resolve
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {o.alerts.length === 0 && (
              <tr>
                <td className="py-2 text-slate-500">No alerts. Rules: {o.rules.map((r) => r.rule.toLowerCase().replace(/_/g, ' ')).join(', ')}.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {!owner && <SiemSettings siem={o.siem} onChange={load} />}

      <div className={card}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-bold">Recent security events</h3>
          <select className="px-2 py-1 rounded border border-slate-200 text-xs" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All categories</option>
            {['AUTH', 'ACCESS', 'ADMIN', 'KEY', 'SUBSTATION', 'CERTIFICATE', 'ANOMALY'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1">Time</th>
              <th>Severity</th>
              <th>Event</th>
              <th>Who</th>
              <th>IP</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <td className="py-1 whitespace-nowrap">{when(e.occurredAt)}</td>
                <td>
                  <Sev s={e.severity} />
                </td>
                <td className="font-mono">{e.eventType}</td>
                <td>{e.actorEmail || '—'}</td>
                <td className="font-mono">{e.sourceIp || ''}</td>
                <td className="text-slate-600">{e.message}</td>
              </tr>
            ))}
            {events.length === 0 && (
              <tr>
                <td className="py-2 text-slate-500" colSpan={6}>
                  No events.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const SiemSettings: React.FC<{ siem: SecurityOverview['siem']; onChange: () => void }> = ({ siem, onChange }) => {
  const [url, setUrl] = useState(siem.webhookUrl);
  const [min, setMin] = useState<SecuritySeverity>(siem.minSeverity);
  const [secret, setSecret] = useState<string | null>(null);
  const save = async (rotateSecret = false) => {
    try {
      const r = await api.security.updateSiem({ webhookUrl: url, minSeverity: min, rotateSecret });
      if (r.secret) setSecret(r.secret);
      toast.success('SIEM forwarding saved', url ? 'Events are sent to your endpoint.' : 'Forwarding is off.');
      onChange();
    } catch (e: any) {
      fail('Could not save')(e);
    }
  };
  return (
    <div className={card}>
      <h3 className="text-sm font-bold mb-1">SIEM forwarding</h3>
      <p className="text-[11px] text-slate-500 mb-2">
        Each event is POSTed as JSON to your HTTPS endpoint (Splunk HEC proxy, Sentinel, Logic App...). Verify header <code>x-certflow-signature</code> = sha256 HMAC of{' '}
        <code>timestamp.body</code> with your signing secret.
      </p>
      <div className="grid md:grid-cols-6 gap-2">
        <input className={`${input} md:col-span-3`} placeholder="https://siem.example.com/certflow" value={url} onChange={(e) => setUrl(e.target.value)} />
        <select className={input} value={min} onChange={(e) => setMin(e.target.value as SecuritySeverity)}>
          {['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((s) => (
            <option key={s} value={s}>
              {s} and above
            </option>
          ))}
        </select>
        <button className={`${btn} bg-blue-600 text-white justify-center`} onClick={() => save()}>
          Save
        </button>
        <button className={`${btn} bg-slate-100 justify-center`} disabled={!siem.webhookUrl} onClick={() => api.security.testSiem().then(() => toast.success('Test event delivered', '')).catch(fail('Test failed'))}>
          <Send className="h-3.5 w-3.5" /> Test
        </button>
      </div>
      <div className="mt-2 text-[11px] text-slate-500 flex items-center gap-2">
        Signing secret: {siem.secretSet ? 'set' : 'not set'}
        {siem.secretSet && (
          <button className="underline" onClick={() => window.confirm('Create a new signing secret? The old one stops working.') && save(true)}>
            rotate
          </button>
        )}
      </div>
      {secret && (
        <div className="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px]">
          Copy this signing secret now; it is not shown again: <code className="font-mono select-all">{secret}</code>
        </div>
      )}
    </div>
  );
};
