import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Globe,
  Loader2,
  Mail,
  Send,
  Server,
  ShieldCheck,
} from 'lucide-react';
import {
  CertificateTrackingMode,
  KeyAlgorithm,
  ValidationMethod,
  type Certificate,
  type LiveTlsProbeResult,
} from '@clm/shared-types';
import { WizardFooter, WizardShell, WizardStepHeader, cn, toast } from '@clm/ui';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import type { OnboardingHook } from './useOnboarding';

interface WelcomeWizardProps {
  onboarding: OnboardingHook;
  certs: Certificate[];
  /** A certificate was added to the inventory during setup. */
  onCertificateAdded: (cert: Certificate) => void;
  /** Setup closed (finished or skipped): back to the dashboard. */
  onClose: () => void;
  /** The user chose to connect a server now. */
  onAddSubstation: () => void;
}

const TOTAL_STEPS = 3;
const THRESHOLDS = [30, 14, 7];

/** "shop.com", "https://shop.com/cart" or "shop.com:443" all become "shop.com". */
function cleanDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .split(/[/?#]/)[0]!
    .replace(/:\d+$/, '');
}

function toKeyAlgorithm(probed: string | undefined): KeyAlgorithm {
  const v = (probed || '').toUpperCase();
  if (v.startsWith('ECDSA') || v.startsWith('EC')) return v.includes('384') ? KeyAlgorithm.ECDSA_P384 : KeyAlgorithm.ECDSA_P256;
  if (v.includes('4096')) return KeyAlgorithm.RSA_4096;
  return KeyAlgorithm.RSA_2048;
}

function daysTone(days: number) {
  if (days <= 7) return { text: 'text-rose-600', chip: 'bg-rose-50 text-rose-700 border-rose-100', label: 'Renew now' };
  if (days <= 30) return { text: 'text-amber-600', chip: 'bg-amber-50 text-amber-700 border-amber-100', label: 'Expiring soon' };
  return { text: 'text-emerald-600', chip: 'bg-emerald-50 text-emerald-700 border-emerald-100', label: 'Healthy' };
}

function fmtDate(iso?: string) {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Issuer DN to a readable name: "CN=R11, O=Let's Encrypt, C=US" -> "Let's Encrypt". */
function issuerName(issuer?: string) {
  if (!issuer) return 'Unknown';
  const org = /(?:^|,\s*)O=([^,]+)/.exec(issuer)?.[1];
  const cn = /(?:^|,\s*)CN=([^,]+)/.exec(issuer)?.[1];
  // "Sectigo Limited (Sectigo Public Server Authentication CA)" -> "Sectigo Limited"
  return (org || cn || issuer).replace(/\s*\(.*$/, '').trim() || issuer;
}

export const WelcomeWizard: React.FC<WelcomeWizardProps> = ({
  onboarding,
  certs,
  onCertificateAdded,
  onClose,
  onAddSubstation,
}) => {
  const { currentUser } = useAuth();
  const [step, setStep] = useState(0);

  // Step 1: check a website
  const [domainInput, setDomainInput] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probe, setProbe] = useState<LiveTlsProbeResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [watched, setWatched] = useState<{ domain: string; days: number } | null>(null);

  // Step 2: alerts
  const [email, setEmail] = useState(onboarding.alertEmail || currentUser?.email || '');
  // A company that never set alerts starts at 30 days, the safest choice.
  const [threshold, setThreshold] = useState(
    onboarding.alertEmail && THRESHOLDS.includes(onboarding.alertThresholdDays) ? onboarding.alertThresholdDays : 30,
  );
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [alertsOn, setAlertsOn] = useState(Boolean(onboarding.alertEmail));

  const existing = useMemo(
    () => (probe ? certs.find((c) => c.domain.toLowerCase() === probe.domain.toLowerCase()) : undefined),
    [certs, probe],
  );

  const finish = (message?: string) => {
    onboarding.markWizardDone();
    if (message) toast.success("You're all set", message);
    onClose();
  };

  const runProbe = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const domain = cleanDomain(domainInput);
    if (!domain) return;
    setDomainInput(domain);
    setProbing(true);
    setProbeError(null);
    setProbe(null);
    try {
      setProbe(await api.certificates.probe(domain, 443));
    } catch (err: any) {
      setProbeError(
        err?.message ||
          `We could not reach https://${domain}. Check the spelling, or try a site that is already online with HTTPS.`,
      );
    } finally {
      setProbing(false);
    }
  };

  const watchCertificate = async () => {
    if (!probe) return;
    if (existing) {
      setWatched({ domain: probe.domain, days: probe.daysRemaining });
      setStep(1);
      return;
    }
    setSaving(true);
    try {
      const created = await api.certificates.create({
        domain: probe.domain,
        sans: probe.sans?.length ? probe.sans : [probe.domain],
        keyAlgorithm: toKeyAlgorithm(probe.keyAlgorithm),
        validationMethod: ValidationMethod.MANUAL,
        trackingMode: CertificateTrackingMode.MONITORED,
        issuer: probe.issuer,
        notBefore: probe.notBefore,
        notAfter: probe.notAfter,
        serialNumber: probe.serialNumber,
        fingerprintSha256: probe.fingerprintSha256,
        autoRenew: false,
        deploymentTargetType: 'EXTERNAL',
      });
      onCertificateAdded(created);
      setWatched({ domain: probe.domain, days: probe.daysRemaining });
      setStep(1);
    } catch (err: any) {
      toast.error('Could not add the certificate', err?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveAlerts = async () => {
    setSavingAlerts(true);
    try {
      await api.tenants.updateMySettings({ alertRecipientEmail: email.trim(), alertThresholdDays: threshold });
      onboarding.setAlertEmail(email.trim());
      onboarding.setAlertThresholdDays(threshold);
      setAlertsOn(true);
      setStep(2);
    } catch (err: any) {
      toast.error('Could not save alerts', err?.message || 'Check the email address and try again.');
    } finally {
      setSavingAlerts(false);
    }
  };

  const sendTest = async () => {
    setSendingTest(true);
    try {
      const res = await api.scheduler.sendTestAlert({ recipientEmail: email.trim() });
      if (res.email.sent) toast.success('Test email sent', `Check the inbox of ${email.trim()}.`);
      else toast.warning('Test email not sent', res.message);
    } catch (err: any) {
      toast.error('Test email failed', err?.message || 'Please try again.');
    } finally {
      setSendingTest(false);
    }
  };

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const firstName = currentUser?.firstName?.trim();

  const aside = (
    <>
      <div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-500 flex items-center justify-center">
            <ShieldCheck className="h-5 w-5 text-white" />
          </div>
          <span className="text-lg font-extrabold tracking-tight">CertFlow</span>
        </div>
        <h1 className="mt-12 text-3xl font-extrabold leading-tight tracking-tight">
          Never let a certificate expire again.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">
          Three quick steps. Most teams finish in under two minutes.
        </p>
      </div>

      <ol className="space-y-3">
        {[
          {
            done: Boolean(watched),
            title: watched ? watched.domain : 'Watch your first website',
            detail: watched ? `${watched.days} days left on its certificate` : 'See its certificate in seconds',
            icon: <Globe className="h-4 w-4" />,
          },
          {
            done: alertsOn,
            title: alertsOn ? 'Expiry alerts are on' : 'Get warned before expiry',
            detail: alertsOn ? `Emails go to ${onboarding.alertEmail || email}` : 'Email, 30 / 14 / 7 days ahead',
            icon: <BellRing className="h-4 w-4" />,
          },
          {
            done: false,
            title: 'Automate renewals',
            detail: 'Optional: connect a server',
            icon: <Server className="h-4 w-4" />,
          },
        ].map((item, i) => (
          <li
            key={i}
            className={cn(
              'flex items-start gap-3 rounded-2xl border p-4 transition-colors',
              item.done ? 'border-emerald-400/30 bg-emerald-400/10' : i === step ? 'border-white/20 bg-white/5' : 'border-white/10',
            )}
          >
            <span
              className={cn(
                'mt-0.5 h-7 w-7 rounded-full flex items-center justify-center shrink-0',
                item.done ? 'bg-emerald-400 text-slate-900' : 'bg-white/10 text-slate-200',
              )}
            >
              {item.done ? <CheckCircle2 className="h-4 w-4" /> : item.icon}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{item.title}</div>
              <div className="text-xs text-slate-300">{item.detail}</div>
            </div>
          </li>
        ))}
      </ol>
    </>
  );

  return (
    <WizardShell
      currentStep={step}
      totalSteps={TOTAL_STEPS}
      aside={aside}
      eyebrow="Quick setup"
      greeting={firstName ? `Hello ${firstName}` : undefined}
      onClose={() => finish()}
    >
      {step === 0 && (
        <div data-testid="onboarding-step-website">
          <WizardStepHeader
            icon={<Globe className="h-6 w-6" />}
            title="Check your first website"
            description="Type a website your company runs. We'll read its certificate and keep watching it for you."
          />

          <form onSubmit={runProbe} className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="onboarding-domain" className="sr-only">
              Website address
            </label>
            <div className="relative flex-1">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">https://</span>
              <input
                id="onboarding-domain"
                autoFocus
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="shop.example.com"
                autoComplete="off"
                spellCheck={false}
                className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-[68px] pr-4 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
              />
            </div>
            <button
              type="submit"
              disabled={probing || !cleanDomain(domainInput)}
              className="h-12 rounded-xl border border-slate-200 bg-slate-900 px-5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {probing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {probing ? 'Checking...' : 'Check'}
            </button>
          </form>

          {probing && (
            <p className="mt-3 text-xs text-slate-500">Connecting to {cleanDomain(domainInput)} and reading its certificate...</p>
          )}

          {probeError && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50 p-3 text-xs text-rose-700" role="alert">
              <AlertCircle className="h-4 w-4 shrink-0 mt-px" />
              <span>{probeError}</span>
            </div>
          )}

          {probe && (
            <div className="mt-5 rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 p-5" data-testid="onboarding-probe-result">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Certificate found</div>
                  <div className="mt-0.5 text-base font-extrabold text-slate-900 truncate">{probe.domain}</div>
                </div>
                <span className={cn('shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold', daysTone(probe.daysRemaining).chip)}>
                  {probe.isExpired ? 'Expired' : daysTone(probe.daysRemaining).label}
                </span>
              </div>

              <div className="mt-4 flex items-end gap-2">
                <span className={cn('text-5xl font-extrabold tracking-tight tabular-nums', daysTone(probe.daysRemaining).text)}>
                  {probe.daysRemaining}
                </span>
                <span className="mb-2 text-sm font-semibold text-slate-500">days left</span>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                <div>
                  <dt className="text-slate-400">Issued by</dt>
                  <dd className="font-bold text-slate-800 truncate">{issuerName(probe.issuer)}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Expires on</dt>
                  <dd className="font-bold text-slate-800">{fmtDate(probe.notAfter)}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-400">Covers</dt>
                  <dd className="font-medium text-slate-700 truncate">{(probe.sans?.length ? probe.sans : [probe.domain]).join(', ')}</dd>
                </div>
              </dl>
              {existing && (
                <p className="mt-4 text-xs font-semibold text-emerald-700">Already in your certificates. We're watching it.</p>
              )}
            </div>
          )}

          <WizardFooter
            primaryLabel={existing ? 'Continue' : 'Watch this certificate'}
            onPrimary={watchCertificate}
            primaryDisabled={!probe}
            primaryLoading={saving}
            secondaryLabel="Skip this step"
            onSecondary={() => setStep(1)}
          />
        </div>
      )}

      {step === 1 && (
        <div data-testid="onboarding-step-alerts">
          <WizardStepHeader
            icon={<BellRing className="h-6 w-6" />}
            title="Get warned before it expires"
            description="We'll email you before any certificate runs out, then remind you again as the date gets closer."
          />

          <label htmlFor="onboarding-email" className="text-xs font-bold text-slate-700">
            Send alerts to
          </label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="onboarding-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
            />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">Add more people later, separated by commas.</p>

          <div className="mt-5 text-xs font-bold text-slate-700">First warning</div>
          <div className="mt-1.5 grid grid-cols-3 gap-2" role="radiogroup" aria-label="First warning">
            {THRESHOLDS.map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={threshold === d}
                onClick={() => setThreshold(d)}
                className={cn(
                  'h-14 rounded-xl border text-sm font-bold transition-all cursor-pointer',
                  threshold === d
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 ring-4 ring-indigo-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300',
                )}
              >
                {d} days before
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            Then again at {[14, 7, 3, 1].filter((d) => d < threshold).join(', ').replace(/, (\d+)$/, ' and $1')} days.
          </p>

          <button
            type="button"
            onClick={sendTest}
            disabled={!emailValid || sendingTest}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:text-indigo-800 disabled:opacity-50 cursor-pointer"
          >
            {sendingTest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Send me a test email
          </button>

          <WizardFooter
            onBack={() => setStep(0)}
            primaryLabel="Turn on alerts"
            onPrimary={saveAlerts}
            primaryDisabled={!emailValid}
            primaryLoading={savingAlerts}
            secondaryLabel="Skip this step"
            onSecondary={() => setStep(2)}
          />
        </div>
      )}

      {step === 2 && (
        <div data-testid="onboarding-step-substation">
          <WizardStepHeader
            icon={<Server className="h-6 w-6" />}
            title="Automate renewals (optional)"
            description="Install a small program called a substation on your server. It renews and installs certificates for you, so nobody has to do it by hand."
          />

          <ul className="space-y-3">
            {[
              { title: 'Only outgoing connections', text: 'Nothing to open in your firewall. It checks in with us every few minutes.' },
              { title: 'Works with what you run', text: 'Nginx, Apache, IIS, Tomcat, Kubernetes, PostgreSQL, MongoDB and more.' },
              { title: 'Safe by design', text: 'It runs only signed jobs, and backs up and restores if anything goes wrong.' },
            ].map((p) => (
              <li key={p.title} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
                <div>
                  <div className="text-sm font-bold text-slate-900">{p.title}</div>
                  <div className="text-xs text-slate-500">{p.text}</div>
                </div>
              </li>
            ))}
          </ul>

          <WizardFooter
            onBack={() => setStep(1)}
            primaryLabel="Add a substation"
            onPrimary={() => {
              onboarding.markWizardDone();
              onAddSubstation();
            }}
            secondaryLabel="I'll do this later"
            onSecondary={() =>
              finish(
                watched
                  ? `We're watching ${watched.domain}. Your Getting started list on the dashboard shows what's next.`
                  : 'Your Getting started list on the dashboard shows what to do next.',
              )
            }
          />
        </div>
      )}
    </WizardShell>
  );
};

