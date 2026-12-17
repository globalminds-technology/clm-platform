import React from 'react';
import { CheckCircle2, Clock3, FilePlus2, Package } from 'lucide-react';
import { FeatureIntro } from '@clm/ui';

const FLOW: { title: string; who: string; done: boolean }[] = [
  { title: 'Requested', who: 'Priya · DevOps', done: true },
  { title: 'Approved', who: 'Ravi · product owner', done: true },
  { title: 'Issued', who: "Let's Encrypt", done: true },
  { title: 'Installed', who: 'web-prod-01 · nginx', done: false },
];

/** A made-up request moving through approval, shown tilted in the corner. */
const ExamplePreview: React.FC = () => (
  <div className="max-w-[430px] rounded-[22px] border border-white/10 bg-[#0B1020]/90 p-5 text-white">
    <div className="flex items-center justify-between">
      <div>
        <div className="text-sm font-bold">api.acme.com</div>
        <div className="text-[11px] text-slate-400">New certificate · Checkout app</div>
      </div>
      <span className="rounded-full bg-emerald-400 px-3 py-1 text-[11px] font-extrabold text-[#052e1c]">APPROVED</span>
    </div>
    <ol className="mt-5 space-y-2">
      {FLOW.map((s) => (
        <li key={s.title} className="flex items-center gap-3 rounded-xl bg-white/[0.04] border border-white/5 px-3 py-2.5">
          {s.done ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <Clock3 className="h-4 w-4 text-amber-300 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold">{s.title}</div>
            <div className="text-[10px] text-slate-400 truncate">{s.who}</div>
          </div>
        </li>
      ))}
    </ol>
  </div>
);

/** First screen of Requests & Approvals, shown until the company has a request. */
export const RequestsIntro: React.FC<{ canRequest: boolean; onRequest: () => void; onProducts: () => void }> = ({
  canRequest,
  onRequest,
  onProducts,
}) => {
  const products = { label: 'Set up products', onClick: onProducts, icon: <Package className="h-4 w-4" /> };
  return (
    <FeatureIntro
      eyebrow="Requests & approvals"
      title="Ask, approve, install. In one place."
      description="Your team asks for a certificate here. The product owner approves it, it is issued, and it is installed on the right server. Everything is recorded."
      points={[
        'No more certificate requests lost in email or chat',
        'The right owner approves; renewals can approve themselves',
        'A full history of who asked, who approved and where it went',
      ]}
      action={canRequest ? { label: 'Request a certificate', onClick: onRequest, icon: <FilePlus2 className="h-4 w-4" /> } : products}
      secondaryAction={canRequest ? products : undefined}
      preview={<ExamplePreview />}
      steps={[
        { title: 'Group your domains', description: 'Create a product (an app or service) and add its domains and approvers.' },
        { title: 'Request a certificate', description: 'Pick the product, the domain and where it should be installed.' },
        { title: 'Approve and install', description: 'The approver says yes; it is issued and installed by itself.' },
      ]}
    />
  );
};
