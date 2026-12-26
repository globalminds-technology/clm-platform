import React from 'react';
import { CheckCircle2, CircleDashed } from 'lucide-react';
import type { CoverageLevel } from '@clm/shared-types';
import { CoverageBadge } from '../certificates/components/CoverageBadge';
import { SCENARIOS, SERVERS } from './helpContent';

const LEVELS: { level: CoverageLevel; text: string }[] = [
  { level: 'WATCH', text: 'CertFlow tracks the certificate and warns you before it expires. A person takes care of the renewal.' },
  { level: 'HAND_OVER', text: 'CertFlow renews the certificate. A person finishes the installation.' },
  { level: 'AUTOMATIC', text: 'The certificate is renewed and installed without anyone doing it by hand.' },
];

const card = 'bg-white rounded-[28px] soft-card p-6 space-y-4';
const th = 'py-2 pr-4 font-bold';
const td = 'py-3 pr-4 text-slate-700';

const Level: React.FC<{ level: CoverageLevel }> = ({ level }) => <CoverageBadge size="md" coverage={{ level, attention: null, target: 'NONE' }} />;

const Heading: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="max-w-2xl">
    <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">{title}</h3>
    <p className="text-xs text-slate-600">{children}</p>
  </div>
);

export const HelpView: React.FC = () => (
  <div className="mr-3 mb-6 space-y-5" data-testid="help-view">
    <section className={card}>
      <Heading title="How far CertFlow goes">Every certificate has one of three levels. You see it in the certificate list.</Heading>
      <dl className="grid md:grid-cols-3 gap-5">
        {LEVELS.map(({ level, text }) => (
          <div key={level} className="space-y-1.5">
            <dt><Level level={level} /></dt>
            <dd className="text-xs text-slate-700">{text}</dd>
          </div>
        ))}
      </dl>
    </section>

    <section className={card}>
      <Heading title="Who does what">CertFlow watches all of these and warns you before they expire.</Heading>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Who does what table">
        <table className="w-full min-w-[640px] text-xs" data-testid="help-scenarios">
          <thead className="text-left text-slate-600"><tr><th className={th}>Your case</th><th className={th}>Level</th><th className={th}>Who renews</th><th className={th}>Who installs</th><th className={th}>What you need</th></tr></thead>
          <tbody>
            {SCENARIOS.map((s) => (
              <tr key={s.name} className="border-t border-slate-100 align-top">
                <th scope="row" className="py-3 pr-4 text-left font-semibold text-slate-900 w-[27%]">
                  {s.name}
                  <span className="block text-[11px] font-normal text-slate-600">{s.how}</span>
                </th>
                <td className={td}><Level level={s.level} /></td>
                <td className={td}>{s.renews}</td>
                <td className={td}>{s.installs}</td>
                <td className={td}>{s.needs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="text-xs text-slate-700 space-y-1.5 list-disc pl-4 max-w-2xl">
        <li>New certificates need a certificate authority (CA). The internal CA is ready to use. Connect others under Integrations.</li>
        <li>Public CAs check that you own the domain. Connect its DNS under Issuance &amp; ACME so CertFlow can answer that check.</li>
        <li>A renewal waits for approval if the CA charges for it, or if the product does not approve renewals by itself.</li>
      </ul>
    </section>

    <section className={card}>
      <Heading title="Supported servers">
        What a substation does on each kind of server. Tested means we ran it on a real server. Try the others on a test server first.
      </Heading>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Supported servers table">
        <table className="w-full min-w-[600px] text-xs" data-testid="help-servers">
          <thead className="text-left text-slate-600"><tr><th className={th}>Server</th><th className={th}>What CertFlow does</th><th className={th}>What you set up</th><th className={th}>Status</th></tr></thead>
          <tbody>
            {Object.entries(SERVERS).map(([profile, s]) => (
              <tr key={profile} className="border-t border-slate-100 align-top">
                <th scope="row" className="py-3 pr-4 text-left font-semibold text-slate-900">{s.name}</th>
                <td className={td}>{s.does}</td>
                <td className={td}>{s.setup}</td>
                <td className="py-3 whitespace-nowrap font-semibold">
                  {s.tested
                    ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Tested</span>
                    : <span className="inline-flex items-center gap-1 text-slate-600"><CircleDashed className="h-3.5 w-3.5" aria-hidden="true" /> Built, not tested yet</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-700 max-w-2xl">
        <strong className="text-slate-900">Not supported:</strong> network appliances such as F5, code-signing certificates and email-signing certificates.
      </p>
    </section>
  </div>
);
