import React from 'react';
import { Cloud, PackageCheck, Server } from 'lucide-react';
import { COVERAGE_LEVEL_LABELS, type CoverageLevel, type RequestTarget } from '@clm/shared-types';

interface Option {
  target: RequestTarget;
  icon: typeof Server;
  title: string;
  level: CoverageLevel;
  text: string;
}

const OPTIONS: Record<'NEW' | 'IMPORT', Option[]> = {
  NEW: [
    { target: 'SUBSTATION', icon: Server, title: 'Substation', level: 'AUTOMATIC', text: 'CertFlow makes the key on your server, installs the certificate and renews it.' },
    { target: 'CLOUD', icon: Cloud, title: 'Cloud account', level: 'WATCH', text: 'The cloud keeps the key. You connect the certificate to a cloud service and start each renewal.' },
    { target: 'NONE', icon: PackageCheck, title: 'No target - issue and hold', level: 'HAND_OVER', text: 'Your server makes the key. CertFlow gets and renews the certificate. You install it.' },
  ],
  IMPORT: [
    { target: 'SUBSTATION', icon: Server, title: 'Substation', level: 'WATCH', text: 'CertFlow installs this certificate once, then warns you before it expires.' },
    { target: 'NONE', icon: PackageCheck, title: 'No target - only track', level: 'WATCH', text: 'CertFlow warns you before it expires. No private key is needed.' },
  ],
};

/** Where the certificate goes, which decides how far CertFlow goes with it. */
export const TargetPicker: React.FC<{ mode: 'NEW' | 'IMPORT'; value: RequestTarget; onChange: (t: RequestTarget) => void }> = ({ mode, value, onChange }) => (
  <fieldset className="space-y-2">
    <legend className="font-bold text-slate-700 mb-2">Where does it go?</legend>
    <div className={`grid gap-3 ${mode === 'NEW' ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
      {OPTIONS[mode].map(({ target, icon: Icon, title, level, text }) => (
        <label
          key={target}
          className={`p-3 rounded-2xl border cursor-pointer flex items-start gap-2.5 focus-within:ring-2 focus-within:ring-blue-500 ${value === target ? 'border-blue-600 bg-blue-50/60' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <input type="radio" name={`target-${mode}`} value={target} checked={value === target} onChange={() => onChange(target)} className="mt-0.5 shrink-0" />
          <span className="min-w-0 space-y-1">
            <span className="flex items-center gap-1.5 font-extrabold text-slate-900"><Icon className="h-3.5 w-3.5 text-blue-600 shrink-0" aria-hidden="true" /> {title}</span>
            <span className="block text-[11px] font-bold text-blue-700">{COVERAGE_LEVEL_LABELS[level]}</span>
            <span className="block text-[11px] text-slate-600">{text}</span>
          </span>
        </label>
      ))}
    </div>
  </fieldset>
);
