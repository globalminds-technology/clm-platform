import React from 'react';
import { Globe, Plus, ShieldCheck } from 'lucide-react';
import { FeatureIntro } from '@clm/ui';

const ROWS: { domain: string; issuer: string; days: number; tone: 'ok' | 'warn' | 'bad' }[] = [
  { domain: 'shop.acme.com', issuer: "Let's Encrypt", days: 84, tone: 'ok' },
  { domain: 'api.acme.com', issuer: 'DigiCert', days: 212, tone: 'ok' },
  { domain: 'mail.acme.com', issuer: 'Sectigo', days: 21, tone: 'warn' },
  { domain: 'old.acme.com', issuer: 'GoDaddy', days: 5, tone: 'bad' },
];

const TONE = {
  ok: 'bg-emerald-400 text-[#052e1c]',
  warn: 'bg-amber-400 text-[#3b2300]',
  bad: 'bg-rose-500 text-white',
};

/** A made-up certificate list, shown tilted in the corner of the intro screen. */
const ExamplePreview: React.FC = () => (
  <div className="max-w-[430px] rounded-[22px] border border-white/10 bg-[#0B1020]/90 p-5 text-white">
    <div className="flex items-center justify-between">
      <div className="text-sm font-bold">Your certificates</div>
      <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-indigo-100">4 watched</span>
    </div>
    <div className="mt-4 space-y-2">
      {ROWS.map((r) => (
        <div key={r.domain} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/5 px-3 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-4 w-4 text-indigo-200 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{r.domain}</div>
              <div className="text-[10px] text-slate-400">{r.issuer}</div>
            </div>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${TONE[r.tone]}`}>{r.days} days</span>
        </div>
      ))}
    </div>
  </div>
);

/** First screen of the Certificates page, shown until the company has a certificate. */
export const CertificatesIntro: React.FC<{ onWatch: () => void; onIssue: () => void }> = ({ onWatch, onIssue }) => (
  <FeatureIntro
        eyebrow="Certificates"
        title="Never let a certificate expire again"
        description="Add the websites you run. We read each certificate, show how many days it has left, and warn you well before it expires."
        points={[
          'See every certificate, its issuer and expiry date in one list',
          'Email alerts at 30, 14 and 7 days, then again near the end',
          'Renew and install automatically once a substation is connected',
        ]}
        action={{ label: 'Watch a website', onClick: onWatch, icon: <Globe className="h-4 w-4" /> }}
        secondaryAction={{ label: 'Issue a new certificate', onClick: onIssue, icon: <Plus className="h-4 w-4" /> }}
        preview={<ExamplePreview />}
        steps={[
          { title: 'Type a website', description: 'Enter a domain like shop.example.com. We check its certificate in seconds.' },
          { title: 'Turn on alerts', description: 'Choose who gets the email and how many days ahead.' },
          { title: 'Automate renewals', description: 'Connect a substation and renewed certificates install themselves.' },
        ]}
      />
);
