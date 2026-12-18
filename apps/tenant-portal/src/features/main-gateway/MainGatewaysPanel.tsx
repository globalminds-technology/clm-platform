import React, { useCallback, useEffect, useState } from 'react';
import { Server, Plus, Building, Cloud, Copy, Trash2, KeyRound, Loader2, MapPin, Info } from 'lucide-react';
import { Modal, toast, SkeletonCard } from '@clm/ui';
import { api } from '../../config/api';

/**
 * The main gateways this tenant owns, beside the shared one. Dedicated ones are hosted
 * by CertFlow in a region we offer (requested here, set up by us); on-premises ones run
 * in the customer's own network and are set up from here with a one-time command.
 * Region (or location) is required and cannot change later.
 */

async function call(path: string, init: RequestInit = {}): Promise<any> {
  const res = await api.http.raw(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const m = body?.message;
    throw new Error(Array.isArray(m) ? m.join(', ') : m || `Request failed (${res.status})`);
  }
  return body;
}

export const loadMainGateways = () => call('main-gateways');

const card = 'bg-white rounded-2xl border border-slate-200 p-5';
const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-800',
  AWAITING_SETUP: 'bg-sky-100 text-sky-800',
  PROVISIONING: 'bg-indigo-100 text-indigo-800',
  REQUESTED: 'bg-amber-100 text-amber-800',
  REJECTED: 'bg-red-100 text-red-800',
  DECOMMISSIONED: 'bg-slate-100 text-slate-500',
};
const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'ACTIVE',
  AWAITING_SETUP: 'WAITING FOR SETUP',
  PROVISIONING: 'BEING SET UP BY CERTFLOW',
  REQUESTED: 'WAITING FOR APPROVAL',
  REJECTED: 'REJECTED',
  DECOMMISSIONED: 'RETIRED',
};
const HUB_STYLE: Record<string, string> = { UP: 'text-emerald-700', DOWN: 'text-red-700', NOT_REPORTING: 'text-slate-400' };
const HUB_LABEL: Record<string, string> = { UP: 'Connected', DOWN: 'Not reachable', NOT_REPORTING: 'Not reporting yet' };

const Pill: React.FC<{ s: string }> = ({ s }) => (
  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${STATUS_STYLE[s] || 'bg-slate-100 text-slate-600'}`}>{STATUS_LABEL[s] || s}</span>
);

const CommandBox: React.FC<{ title: string; command: string; note?: React.ReactNode }> = ({ title, command, note }) => (
  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
    <div className="flex items-center justify-between mb-2">
      <span className="text-xs font-bold text-slate-700">{title}</span>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(command);
          toast.info('Copied', 'Command copied to the clipboard.');
        }}
        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 cursor-pointer"
      >
        <Copy className="h-3.5 w-3.5" /> Copy
      </button>
    </div>
    <pre className="text-[11px] font-mono whitespace-pre-wrap break-all text-slate-800">{command}</pre>
    {note && <p className="text-[11px] text-slate-500 mt-2">{note}</p>}
  </div>
);

type Setup = { token: string; installCommand: string; expiresAt: string } | null;

export const MainGatewaysPanel: React.FC<{ onChanged?: () => void; reloadKey?: number }> = ({ onChanged, reloadKey }) => {
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [setupFor, setSetupFor] = useState<{ name: string; setup: Setup } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setD(await loadMainGateways());
    } catch (e: any) {
      toast.error('Could not load main gateways', e?.message);
    } finally {
      setLoading(false);
    }
  }, []);
  // Reload with the page's Refresh, and every 30 s so setup and approvals show up on their own.
  useEffect(() => {
    load();
  }, [load, reloadKey]);
  useEffect(() => {
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const refresh = () => {
    load();
    onChanged?.();
  };

  const newSetup = async (mg: any) => {
    try {
      const setup = await call(`main-gateways/${mg.id}/setup-token`, { method: 'POST' });
      setSetupFor({ name: mg.name, setup });
      load();
    } catch (e: any) {
      toast.error('Could not create the setup command', e?.message);
    }
  };

  const retire = async (mg: any) => {
    const what = mg.status === 'REQUESTED' ? 'Cancel this request' : `Retire "${mg.name}"`;
    if (!window.confirm(`${what}? This cannot be undone. Its region becomes free for a new main gateway.`)) return;
    try {
      await call(`main-gateways/${mg.id}`, { method: 'DELETE' });
      toast.success('Done', mg.status === 'REQUESTED' ? 'Request cancelled.' : 'Main gateway retired.');
      refresh();
    } catch (e: any) {
      toast.error('Could not retire it', e?.message);
    }
  };

  if (!d) return loading ? <SkeletonCard lines={3} /> : <div className={`${card} text-sm text-slate-400`}>No data</div>;

  const plan = d.plan;
  const owned: any[] = d.mainGateways;

  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Server className="h-4 w-4" /> Your main gateways</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Your plan ({plan.tier}) includes <b>{plan.included}</b> owned main gateway{plan.included === 1 ? '' : 's'}; you use <b>{plan.used}</b>.
            {!plan.canAddWithinPlan && ' More can be added as a paid add-on after approval.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" /> Add main gateway
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {/* The shared one everybody starts on */}
        <div className="rounded-xl border border-slate-200 p-3 bg-slate-50/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold flex items-center gap-1.5"><Cloud className="h-4 w-4 text-slate-400" /> {d.shared.name}</span>
            <Pill s="ACTIVE" />
          </div>
          <div className="text-xs text-slate-500 mt-1">Run by CertFlow for all customers · no region</div>
          <div className="text-xs mt-2">
            <span className={`font-semibold ${HUB_STYLE[d.shared.hub.state]}`}>{HUB_LABEL[d.shared.hub.state]}</span>
            <span className="text-slate-500"> · {d.shared.substations} substation{d.shared.substations === 1 ? '' : 's'}</span>
          </div>
        </div>

        {owned.map((mg) => (
          <div key={mg.id} className={`rounded-xl border p-3 ${['REJECTED', 'DECOMMISSIONED'].includes(mg.status) ? 'border-slate-200 opacity-60' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold flex items-center gap-1.5 truncate" title={mg.name}>
                {mg.hosting === 'ON_PREM' ? <Building className="h-4 w-4 text-slate-400" /> : <Cloud className="h-4 w-4 text-slate-400" />}
                {mg.name}
              </span>
              <Pill s={mg.status} />
            </div>
            <div className="text-xs text-slate-500 mt-1 flex items-center gap-1">
              <MapPin className="h-3 w-3" />
              {mg.hosting === 'ON_PREM' ? 'On-premises' : 'Dedicated (hosted by CertFlow)'} · {mg.regionName ? `${mg.regionName} (${mg.region})` : mg.region}
              {mg.isAddon && <span className="ml-1 px-1 rounded bg-violet-100 text-violet-800 text-[10px] font-bold">ADD-ON</span>}
            </div>
            {mg.status === 'ACTIVE' && (
              <div className="text-xs mt-2">
                <span className={`font-semibold ${HUB_STYLE[mg.hub.state]}`}>{HUB_LABEL[mg.hub.state]}</span>
                <span className="text-slate-500"> · {mg.substations} of {d.substationCap} substations</span>
                {mg.publicUrl && <div className="font-mono text-[11px] text-slate-500 truncate" title={mg.publicUrl}>{mg.publicUrl}</div>}
              </div>
            )}
            {mg.status === 'REQUESTED' && (
              <p className="text-[11px] text-slate-500 mt-2">CertFlow reviews the request{mg.isAddon ? ' (beyond your plan, billed as an add-on)' : ''}.</p>
            )}
            {mg.status === 'PROVISIONING' && <p className="text-[11px] text-slate-500 mt-2">Approved. CertFlow is setting it up in this region.</p>}
            {mg.status === 'AWAITING_SETUP' && <p className="text-[11px] text-slate-500 mt-2">Run the setup command on a server in your network.</p>}
            {mg.status === 'REJECTED' && mg.decisionNote && <p className="text-[11px] text-red-700 mt-2">Reason: {mg.decisionNote}</p>}

            {!['REJECTED', 'DECOMMISSIONED'].includes(mg.status) && (
              <div className="flex gap-3 mt-3">
                {mg.hosting === 'ON_PREM' && ['AWAITING_SETUP', 'ACTIVE'].includes(mg.status) && (
                  <button type="button" onClick={() => newSetup(mg)} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 cursor-pointer">
                    <KeyRound className="h-3.5 w-3.5" /> {mg.status === 'ACTIVE' ? 'Reinstall command' : 'Setup command'}
                  </button>
                )}
                <button type="button" onClick={() => retire(mg)} className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 cursor-pointer">
                  <Trash2 className="h-3.5 w-3.5" /> {mg.status === 'REQUESTED' ? 'Cancel request' : 'Retire'}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <AddMainGatewayModal
        isOpen={adding}
        onClose={() => setAdding(false)}
        regions={d.regions}
        withinPlan={plan.canAddWithinPlan}
        onCreated={(res) => {
          setAdding(false);
          refresh();
          const mg = res.mainGateway;
          if (res.setup) setSetupFor({ name: mg.name, setup: res.setup });
          else toast.success('Request sent', mg.isAddon ? 'This is beyond your plan; CertFlow approves add-ons.' : 'CertFlow will set it up and let you know.');
        }}
      />

      <Modal isOpen={!!setupFor} onClose={() => setSetupFor(null)} title={`Set up ${setupFor?.name ?? ''}`} maxWidth="lg">
        {setupFor?.setup && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Run this on a Linux server with Docker in your network. Replace <code>&lt;this-host&gt;</code> with the address your substations will use.
              The hub registers itself with CertFlow and turns <b>Active</b>.
            </p>
            <CommandBox
              title="Setup command"
              command={setupFor.setup.installCommand}
              note={<>The token in it works once and expires {new Date(setupFor.setup.expiresAt).toLocaleString()}. It is shown only now.</>}
            />
          </div>
        )}
      </Modal>
    </div>
  );
};

const AddMainGatewayModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  regions: { code: string; name: string }[];
  withinPlan: boolean;
  onCreated: (res: any) => void;
}> = ({ isOpen, onClose, regions, withinPlan, onCreated }) => {
  const [hosting, setHosting] = useState<'ON_PREM' | 'DEDICATED'>('ON_PREM');
  const [name, setName] = useState('');
  const [region, setRegion] = useState('');
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName('');
      setLocation('');
      setRegion(regions[0]?.code || '');
      setError('');
    }
  }, [isOpen, regions]);

  const submit = async () => {
    const r = hosting === 'DEDICATED' ? region : location.trim();
    if (name.trim().length < 2) return setError('Give it a name (at least 2 characters).');
    if (!r) return setError(hosting === 'DEDICATED' ? 'Pick a region.' : 'Enter where it runs, for example "Chennai DC".');
    setBusy(true);
    setError('');
    try {
      onCreated(await call('main-gateways', { method: 'POST', body: JSON.stringify({ name: name.trim(), hosting, region: r }) }));
    } catch (e: any) {
      setError(e?.message || 'Could not add it');
    } finally {
      setBusy(false);
    }
  };

  const opt = (v: 'ON_PREM' | 'DEDICATED', title: string, sub: string, Icon: any) => (
    <button
      type="button"
      onClick={() => setHosting(v)}
      className={`text-left rounded-xl border p-3 cursor-pointer ${hosting === v ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200'}`}
    >
      <div className="text-sm font-semibold flex items-center gap-1.5"><Icon className="h-4 w-4" /> {title}</div>
      <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>
    </button>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add a main gateway" maxWidth="lg">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {opt('ON_PREM', 'On-premises', 'Runs in your network. You set it up with one command.', Building)}
          {opt('DEDICATED', 'Dedicated', 'CertFlow hosts it for you only, in a region you pick.', Cloud)}
        </div>
        <label className="block text-xs font-semibold text-slate-700">
          Name
          <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={name} maxLength={120}
            onChange={(e) => { setName(e.target.value); setError(''); }} placeholder={hosting === 'ON_PREM' ? 'Chennai main gateway' : 'Mumbai main gateway'} />
        </label>
        {hosting === 'DEDICATED' ? (
          <label className="block text-xs font-semibold text-slate-700">
            Region
            <select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={region} onChange={(e) => { setRegion(e.target.value); setError(''); }}>
              {regions.map((r) => <option key={r.code} value={r.code}>{r.name} ({r.code})</option>)}
            </select>
          </label>
        ) : (
          <label className="block text-xs font-semibold text-slate-700">
            Location
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={location} maxLength={120}
              onChange={(e) => { setLocation(e.target.value); setError(''); }} placeholder="Chennai DC" />
          </label>
        )}
        <p className="text-[11px] text-slate-500 flex gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 mt-px" />
          The region cannot be changed later, and you can have one main gateway per region. To move, add a new one and move the substations.
        </p>
        {!withinPlan && (
          <p className="text-[11px] text-violet-800 bg-violet-50 rounded-lg px-3 py-2">
            Your plan's included main gateways are in use. This one is an add-on: CertFlow approves it and it is billed on top of your plan.
          </p>
        )}
        {hosting === 'DEDICATED' && withinPlan && (
          <p className="text-[11px] text-slate-500">CertFlow reviews the request and sets it up; you see it turn Active here.</p>
        )}
        {error && <p className="text-[13px] text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 cursor-pointer">Cancel</button>
          <button type="button" onClick={submit} disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white cursor-pointer disabled:opacity-50">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {hosting === 'ON_PREM' && withinPlan ? 'Add and get setup command' : 'Send request'}
          </button>
        </div>
      </div>
    </Modal>
  );
};

/** Move one substation to another main gateway; shows the command that re-registers it. */
export const MoveSubstationModal: React.FC<{
  substation: { id: string; name: string; mainGatewayId: string | null } | null;
  onClose: () => void;
  onMoved: () => void;
}> = ({ substation, onClose, onMoved }) => {
  const [list, setList] = useState<any>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!substation) return;
    setResult(null);
    setError('');
    setTarget('');
    loadMainGateways().then(setList).catch((e) => setError(e.message));
  }, [substation]);

  const choices: { id: string; label: string }[] = list
    ? [
        { id: 'shared', label: 'Shared main gateway' },
        ...list.mainGateways
          .filter((m: any) => m.status === 'ACTIVE')
          .map((m: any) => ({ id: m.id, label: `${m.name} · ${m.regionName || m.region} (${m.substations}/${list.substationCap})` })),
      ].filter((c) => c.id !== (substation?.mainGatewayId || 'shared'))
    : [];

  const move = async () => {
    if (!substation) return;
    if (!target) return setError('Pick where to move it.');
    setBusy(true);
    setError('');
    try {
      const r = await call('main-gateways/move-substation', {
        method: 'POST',
        body: JSON.stringify({ substationId: substation.id, mainGatewayId: target === 'shared' ? null : target }),
      });
      setResult(r);
      onMoved();
    } catch (e: any) {
      setError(e?.message || 'Could not move it');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={!!substation} onClose={onClose} title={`Move ${substation?.name ?? ''}`} maxWidth="lg">
      {result ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Moved. The substation is offline until you run this on its host; it then registers with its new main gateway and picks up its jobs.
          </p>
          <CommandBox title="Linux" command={result.enrollment.installCommand} />
          {result.enrollment.installCommandWindows && <CommandBox title="Windows (PowerShell as administrator)" command={result.enrollment.installCommandWindows} />}
        </div>
      ) : (
        <div className="space-y-4">
          <label className="block text-xs font-semibold text-slate-700">
            Move to
            <select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={target} onChange={(e) => { setTarget(e.target.value); setError(''); }}>
              <option value="">Choose a main gateway…</option>
              {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <p className="text-[11px] text-slate-500">
            Only active main gateways are listed. The substation stops until it is registered again with the command shown next; its certificates and jobs stay.
          </p>
          {error && <p className="text-[13px] text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 cursor-pointer">Cancel</button>
            <button type="button" onClick={move} disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white cursor-pointer disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Move
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};
