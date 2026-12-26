import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Send, Trash2, Upload } from 'lucide-react';
import { COVERAGE_LEVEL_LABELS, INSTALL_PROFILES, type ApplyMode, type CertType, type CoverageChecklist, type Gateway, type PlacementInput, type PolicyCheck, type Product, type RequestIssuer, type RequestTarget } from '@clm/shared-types';
import { toast } from '@clm/ui';
import { api } from '../../../config/api';
import { CsrInput } from '../../certificates/components/CsrInput';
import { SetupChecklist } from '../../certificates/components/SetupChecklist';
import { TargetPicker } from './TargetPicker';
import { errMsg } from './shared';

interface Props {
  mode: 'NEW' | 'IMPORT';
  onCreated: (requestId: string) => void;
}

const PROFILES = INSTALL_PROFILES;
const PROFILE_LABELS: Record<string, string> = {
  WINDOWS_STORE: 'Windows cert store', MSSQL: 'SQL Server', IIS: 'IIS', KUBERNETES: 'Kubernetes secret', TOMCAT: 'Tomcat (PKCS#12)', HAPROXY: 'HAProxy',
};
/** Extra target fields shown per profile (the rest use defaults). */
const TARGET_FIELDS: Record<string, { k: keyof PlacementInput; ph: string }[]> = {
  IIS: [{ k: 'site', ph: 'IIS site (Default Web Site)' }, { k: 'hostHeader', ph: 'host header (domain)' }, { k: 'bindingPort', ph: 'port (443)' }],
  WINDOWS_STORE: [{ k: 'storeName', ph: 'store (My)' }],
  MSSQL: [{ k: 'sqlInstance', ph: 'instance (MSSQLSERVER)' }],
  TOMCAT: [{ k: 'keystorePath', ph: 'keystore .p12 path (default)' }],
  KUBERNETES: [{ k: 'namespace', ph: 'namespace (default)' }, { k: 'secretName', ph: 'secret name (default)' }],
  HAPROXY: [{ k: 'bundlePath', ph: 'PEM bundle path (default)' }],
  MONGODB: [{ k: 'bundlePath', ph: 'PEM bundle path (default)' }],
};
/** Always there; the server's list adds the connected CAs. */
const INTERNAL_CA: RequestIssuer = { id: 'INTERNAL', name: 'Internal CA (private trust)', targets: ['SUBSTATION', 'NONE'] };
const blankPlacement = (label: string): PlacementInput => ({ label, gatewayId: '', profile: 'NGINX' });

export const NewRequestForm: React.FC<Props> = ({ mode, onCreated }) => {
  const [substations, setSubstations] = useState<Gateway[]>([]);
  const [issuers, setIssuers] = useState<RequestIssuer[]>([INTERNAL_CA]);
  const [products, setProducts] = useState<Product[]>([]);
  const [certType, setCertType] = useState<CertType>('WILDCARD');
  const [commonName, setCommonName] = useState('');
  const [sans, setSans] = useState('');
  const [keyAlgorithm, setKeyAlgorithm] = useState<'ECDSA_P256' | 'ECDSA_P384' | 'RSA_2048' | 'RSA_4096'>('ECDSA_P256');
  const [target, setTarget] = useState<RequestTarget>('SUBSTATION');
  const [csrPem, setCsrPem] = useState('');
  const [chosenIssuer, setChosenIssuer] = useState('INTERNAL');
  const [productId, setProductId] = useState('');
  const [placements, setPlacements] = useState<PlacementInput[]>([blankPlacement('DC'), blankPlacement('DR')]);
  const [applyMode, setApplyMode] = useState<ApplyMode>('AUTO');
  const [applyAt, setApplyAt] = useState('');
  const [justification, setJustification] = useState('');
  const [certificatePem, setCertificatePem] = useState('');
  const [chainPem, setChainPem] = useState('');
  const [privateKeyPem, setPrivateKeyPem] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [blocked, setBlocked] = useState<PolicyCheck[]>([]);

  useEffect(() => {
    api.gateways.list().then((g: any[]) => setSubstations(g.filter((x) => x.agentKind === 'SUBSTATION'))).catch(() => undefined);
    api.workflow.requestIssuers().then(setIssuers).catch(() => undefined);
    api.workflow.listProducts().then(setProducts).catch(() => undefined);
  }, []);

  // Only the CAs that can serve the chosen target.
  const issuerOptions = issuers.filter((i) => i.targets.includes(target));
  const issuer = issuerOptions.some((i) => i.id === chosenIssuer) ? chosenIssuer : (issuerOptions[0]?.id ?? '');
  const names = [...new Set([commonName, ...sans.split(/[\s,]+/)].map((s) => s.trim().toLowerCase()).filter(Boolean))];
  const onSubstation = target === 'SUBSTATION';

  const setPl = (i: number, patch: Partial<PlacementInput>) => setPlacements((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const canSubmit = useMemo(
    () =>
      (!onSubstation || (placements.length > 0 && placements.every((p) => p.label.trim() && p.gatewayId) && (applyMode !== 'SCHEDULED' || applyAt)))
      && (mode === 'IMPORT'
        ? certificatePem.trim() && (!onSubstation || privateKeyPem.trim())
        : commonName.trim() && issuer && (target !== 'NONE' || csrPem.trim())),
    [onSubstation, target, placements, mode, certificatePem, privateKeyPem, commonName, issuer, csrPem, applyMode, applyAt],
  );

  // What this request still needs, checked again shortly after each change.
  const [checklist, setChecklist] = useState<CoverageChecklist | null>(null);
  const checklistKey = JSON.stringify({
    mode, applyMode, target,
    hasCsr: !!csrPem.trim(),
    issuer: mode === 'NEW' ? issuer || undefined : undefined,
    names: mode === 'NEW' ? names : [],
    placements: (onSubstation ? placements : []).map((p) => ({ label: p.label, gatewayId: p.gatewayId || undefined, profile: p.profile })),
  });
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      api.workflow.requestChecklist(JSON.parse(checklistKey)).then((c) => alive && setChecklist(c)).catch(() => alive && setChecklist(null));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [checklistKey]);

  const readFile = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) f.text().then(set);
    e.target.value = '';
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBlocked([]);
    const cleanPlacements = (onSubstation ? placements : []).map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v !== undefined)) as unknown as PlacementInput);
    const common = {
      placements: cleanPlacements,
      applyMode: onSubstation ? applyMode : 'MANUAL' as const,
      applyAt: onSubstation && applyMode === 'SCHEDULED' ? new Date(applyAt).toISOString() : undefined,
      justification: justification || undefined,
      productId: productId || undefined,
    };
    try {
      const r =
        mode === 'IMPORT'
          ? await api.workflow.importCertificate({ ...common, certificatePem, chainPem: chainPem || undefined, privateKeyPem: onSubstation ? privateKeyPem : undefined })
          : await api.workflow.submitRequest({
              ...common, certType, commonName, issuer,
              ...(target === 'NONE' ? { csrPem: csrPem.trim() } : { keyAlgorithm }),
              sans: sans.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean),
            });
      setPrivateKeyPem('');
      toast.success(mode === 'IMPORT' ? 'Import submitted' : 'Request submitted', r.status === 'PENDING_ASSIGNMENT' ? 'Waiting for a Tenant Admin to assign a product' : 'Sent for approval');
      onCreated(r.id);
    } catch (err: any) {
      const checks: PolicyCheck[] = err?.details?.policy?.checks || [];
      setBlocked(checks.filter((c) => !c.passed));
      toast.error('Request refused', errMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5 text-xs" data-testid={mode === 'IMPORT' ? 'import-form' : 'new-request-form'}>
      <TargetPicker mode={mode} value={target} onChange={(t) => { setTarget(t); if (t !== 'SUBSTATION') setPrivateKeyPem(''); }} />

      {mode === 'NEW' ? (
        <div className="grid md:grid-cols-2 gap-3">
          <label className="space-y-1"><span className="font-bold text-slate-700">Type</span>
            <select className="input-sm w-full" value={certType} onChange={(e) => setCertType(e.target.value as CertType)}>
              <option value="WILDCARD">Wildcard (*.example.com)</option><option value="SINGLE">Single name</option><option value="SAN">Multi-name (SAN)</option><option value="INTERNAL">Internal</option>
            </select>
          </label>
          <label className="space-y-1"><span className="font-bold text-slate-700">Common name</span>
            <input className="input-sm w-full" value={commonName} onChange={(e) => setCommonName(e.target.value)} placeholder={certType === 'WILDCARD' ? '*.shop.example.com' : 'shop.example.com'} required />
          </label>
          <label className="space-y-1"><span className="font-bold text-slate-700">Additional names</span>
            <input className="input-sm w-full" value={sans} onChange={(e) => setSans(e.target.value)} placeholder="shop.example.com, api.example.com" />
          </label>
          {target !== 'NONE' && <label className="space-y-1"><span className="font-bold text-slate-700">Key algorithm</span>
            <select className="input-sm w-full" value={keyAlgorithm} onChange={(e) => setKeyAlgorithm(e.target.value as any)}>
              <option value="ECDSA_P256">ECDSA P-256</option><option value="ECDSA_P384">ECDSA P-384</option><option value="RSA_2048">RSA 2048</option><option value="RSA_4096">RSA 4096</option>
            </select>
          </label>}
          <label className="space-y-1"><span className="font-bold text-slate-700">Issuer</span>
            <select className="input-sm w-full" value={issuer} onChange={(e) => setChosenIssuer(e.target.value)}>
              {!issuerOptions.length && <option value="">No CA for this target</option>}
              {issuerOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {target === 'NONE' && <div className="md:col-span-2"><CsrInput names={names} value={csrPem} onChange={setCsrPem} /></div>}
        </div>
      ) : (
        <div className="grid md:grid-cols-3 gap-3">
          {([['Certificate (PEM)', certificatePem, setCertificatePem], ['Chain (PEM, optional)', chainPem, setChainPem], ['Private key (PEM)', privateKeyPem, setPrivateKeyPem]] as const).filter(([t]) => onSubstation || !t.startsWith('Private')).map(([t, v, set]) => (
            <label key={t} className="space-y-1"><span className="font-bold text-slate-700 flex items-center justify-between">{t}
              <span className="text-blue-600 cursor-pointer flex items-center gap-1"><Upload className="h-3 w-3" /> file<input type="file" className="hidden" accept=".pem,.crt,.cer,.key" onChange={readFile(set)} /></span></span>
              <textarea className="input-sm w-full h-28 font-mono text-[10px]" value={v} onChange={(e) => set(e.target.value)} spellCheck={false} autoComplete="off" />
            </label>
          ))}
          <p className="md:col-span-3 text-[11px] text-slate-500">{onSubstation
            ? 'The private key is encrypted on arrival for each chosen substation (X25519 + AES-256-GCM). Only that substation can decrypt it; it is never stored in clear.'
            : 'Keep the private key on your server. CertFlow does not need it.'}</p>
        </div>
      )}

      <label className="block space-y-1 max-w-sm"><span className="font-bold text-slate-700">Product</span>
        <select className="input-sm w-full" value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">Resolve from the domain</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>

      {onSubstation && <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-700">Placements</span>
          <button type="button" onClick={() => setPlacements((p) => [...p, blankPlacement(`SITE${p.length + 1}`)])} className="text-blue-600 font-bold flex items-center gap-1 cursor-pointer"><Plus className="h-3.5 w-3.5" /> Add placement</button>
        </div>
        {substations.length === 0 && <p className="text-amber-700">No Go substations enrolled yet. Enroll one under Gateways first.</p>}
        {placements.map((p, i) => (
          <div key={i} className="grid md:grid-cols-12 gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200" data-testid="placement-row">
            <input className="input-sm md:col-span-1" value={p.label} onChange={(e) => setPl(i, { label: e.target.value.toUpperCase() })} aria-label="Label" />
            <select className="input-sm md:col-span-3" value={p.gatewayId} onChange={(e) => setPl(i, { gatewayId: e.target.value })} aria-label="Substation">
              <option value="">Substation…</option>
              {substations.map((g: any) => <option key={g.id} value={g.id}>{g.name}{g.environment ? ` · ${g.environment}` : ''}</option>)}
            </select>
            <select className="input-sm md:col-span-2" value={p.profile} onChange={(e) => setPl(i, { profile: e.target.value })} aria-label="Profile">
              {PROFILES.map((x) => <option key={x} value={x}>{PROFILE_LABELS[x] || x}</option>)}
            </select>
            {TARGET_FIELDS[p.profile || ''] ? (
              <div className="md:col-span-4 grid grid-cols-3 gap-2">
                {TARGET_FIELDS[p.profile || '']!.map((f) => (
                  <input
                    key={f.k}
                    className="input-sm"
                    value={(p[f.k] as any) ?? ''}
                    onChange={(e) => setPl(i, { [f.k]: f.k === 'bindingPort' ? (Number(e.target.value) || undefined) : e.target.value } as Partial<PlacementInput>)}
                    placeholder={f.ph}
                    aria-label={f.ph}
                  />
                ))}
              </div>
            ) : (
              <>
                <input className="input-sm md:col-span-2" value={p.certPath || ''} onChange={(e) => setPl(i, { certPath: e.target.value })} placeholder="cert path (default)" aria-label="Certificate path" />
                <input className="input-sm md:col-span-2" value={p.keyPath || ''} onChange={(e) => setPl(i, { keyPath: e.target.value })} placeholder="key path (default)" aria-label="Key path" />
              </>
            )}
            <input className="input-sm md:col-span-1" value={p.verifyHost || ''} onChange={(e) => setPl(i, { verifyHost: e.target.value })} placeholder="verify host" aria-label="Verify host" />
            <button type="button" onClick={() => setPlacements((ps) => ps.filter((_, j) => j !== i))} className="md:col-span-1 text-slate-400 hover:text-rose-600 cursor-pointer justify-self-end" aria-label="Remove placement"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>}

      <div className="grid md:grid-cols-3 gap-3">
        {onSubstation && <label className="space-y-1"><span className="font-bold text-slate-700">Apply</span>
          <select className="input-sm w-full" value={applyMode} onChange={(e) => setApplyMode(e.target.value as ApplyMode)}>
            <option value="AUTO">Automatically when issued</option><option value="SCHEDULED">At a scheduled time</option><option value="MANUAL">Manually (Apply button)</option>
          </select>
        </label>}
        {onSubstation && applyMode === 'SCHEDULED' && (
          <label className="space-y-1"><span className="font-bold text-slate-700">Apply at</span>
            <input className="input-sm w-full" type="datetime-local" value={applyAt} onChange={(e) => setApplyAt(e.target.value)} required />
          </label>
        )}
        <label className="space-y-1 md:col-span-1"><span className="font-bold text-slate-700">Justification</span>
          <input className="input-sm w-full" value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Why is this needed?" />
        </label>
      </div>

      {checklist?.level && (
        <div className="space-y-2">
          <p className="text-slate-600">
            <span className="font-bold text-slate-800">Coverage level: {COVERAGE_LEVEL_LABELS[checklist.level]}.</span>{' '}
            {mode === 'IMPORT'
              ? onSubstation
                ? 'CertFlow installs this certificate once, then only tracks it. You renew it yourself.'
                : 'CertFlow only tracks this certificate and warns you before it expires. You renew it yourself.'
              : target === 'CLOUD'
                ? 'CertFlow gets this certificate from the cloud CA, then tracks it. You start each renewal.'
              : checklist.level === 'HAND_OVER'
                ? 'CertFlow renews this certificate. A person finishes the installation.'
                : 'CertFlow renews this certificate and installs it on the server.'}
          </p>
          <SetupChecklist checklist={checklist} emptyText="Nothing to set up." />
        </div>
      )}

      {blocked.length > 0 && (
        <ul className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 space-y-1" data-testid="policy-errors">
          {blocked.map((c, i) => <li key={i}><span className="font-bold">{c.name}:</span> {c.detail}</li>)}
        </ul>
      )}

      <button type="submit" disabled={!canSubmit || submitting} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
        {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} {mode === 'IMPORT' ? 'Submit import' : 'Submit request'}
      </button>
    </form>
  );
};
