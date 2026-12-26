import React from 'react';
import { CheckCircle2, Circle, Clock, Loader2, XCircle } from 'lucide-react';
import type { CertificateRequestDetail, Placement } from '@clm/shared-types';
import { fmt } from './shared';

type State = 'done' | 'active' | 'waiting' | 'failed' | 'todo';
interface Step {
  title: string;
  note?: string;
  state: State;
  at?: string | null;
}

const ICON: Record<State, React.ReactNode> = {
  done: <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
  active: <Loader2 className="h-4 w-4 text-blue-600 animate-spin" />,
  waiting: <Clock className="h-4 w-4 text-amber-500" />,
  failed: <XCircle className="h-4 w-4 text-rose-600" />,
  todo: <Circle className="h-4 w-4 text-slate-300" />,
};

/** Which step of the placement journey a status belongs to: 0 key, 1 issue, 2 install, 3 finished. */
function stage(p: Placement): number {
  switch (p.status) {
    case 'PENDING':
    case 'KEY_PENDING': return 0;
    case 'ISSUING': return 1;
    case 'DEPLOYED': return 3;
    case 'FAILED':
      if (!p.keyId) return 0;
      return /^install/i.test(p.errorMessage || '') || p.fingerprintSha256 ? 2 : 1;
    default: return 2; // ISSUED, AWAITING_APPLY, SCHEDULED, DEPLOYING
  }
}

function pathsText(p: Placement): string {
  const v = Object.entries(p.installPaths || {});
  if (!v.length) return 'the default location for this profile';
  return v.map(([, x]) => x).join('  +  ');
}

/** The journey of one placement, from "key made on the server" to "installed". */
function placementSteps(d: CertificateRequestDetail, p: Placement): Step[] {
  const at = stage(p);
  const failed = p.status === 'FAILED';
  const st = (i: number, activeWhenCurrent: State = 'active'): State => (i < at ? 'done' : i === at ? (failed ? 'failed' : activeWhenCurrent) : 'todo');
  const where = `${p.gatewayName || 'substation'} (${p.profile})`;
  const waiting = p.status === 'KEY_PENDING' || p.status === 'PENDING';
  return [
    {
      title: 'Private key created on your server',
      note: waiting
        ? `Waiting for ${where} to pick up the job. It checks in about every 5 minutes. The key never leaves the server.`
        : 'The key was made on the server and never left it. Only the signing request came back.',
      state: st(0, waiting ? 'waiting' : 'active'),
    },
    {
      title: `Certificate issued by ${d.issuer === 'INTERNAL' ? 'the internal CA' : 'the CA'}`,
      note: at <= 1
        ? 'The CA is checking you own the name. For DNS validation CertFlow adds a TXT record at your DNS host and waits for it to appear.'
        : 'The CA signed the request after the ownership check.',
      state: st(1),
    },
    {
      title: p.status === 'DEPLOYED' ? 'Installed on the server' : 'Install on the server',
      note: `Files go to ${pathsText(p)} on ${where}. ${p.status === 'SCHEDULED' ? 'Scheduled for a later time.' : p.status === 'AWAITING_APPLY' ? 'Waiting for someone to press Apply.' : 'The substation checks the path is allowed, writes the files, then runs the web-server config test and reload.'}${p.webServerNote ? ` Web server: ${p.webServerNote}.` : ''}`,
      state: p.status === 'DEPLOYING' ? 'active' : p.status === 'SCHEDULED' || p.status === 'AWAITING_APPLY' ? 'waiting' : st(2),
      at: p.deployedAt,
    },
    {
      title: p.verifiedAt ? 'Verified over HTTPS' : 'Live',
      note:
        p.status !== 'DEPLOYED' ? undefined
        : p.verifiedAt ? 'The substation connected to the server and confirmed it now serves this exact certificate.'
        : p.verifyNote ? `Installed, but the HTTPS check did not pass: ${p.verifyNote}`
        : 'Installed and reloaded. Open the site over https to confirm.',
      state: p.status !== 'DEPLOYED' ? 'todo' : p.verifiedAt ? 'done' : p.verifyNote ? 'waiting' : 'done',
      at: p.verifiedAt,
    },
  ];
}

/** The only step after approval when there is no placement. */
function heldStep(d: CertificateRequestDetail): Step {
  const done = d.status === 'ISSUED';
  if (d.requestType === 'IMPORT') return { title: 'Tracked by CertFlow', note: done ? 'CertFlow warns you before it expires.' : undefined, state: done ? 'done' : 'todo' };
  return {
    title: 'Certificate issued',
    note: done ? 'Open it under Certificates. CertFlow does not install it.' : undefined,
    state: done ? 'done' : d.status === 'FAILED' ? 'failed' : ['APPROVED', 'ISSUING'].includes(d.status) ? 'active' : 'todo',
  };
}

/** Steps before any placement work starts. */
function requestSteps(d: CertificateRequestDetail): Step[] {
  const failedPolicy = d.policy.checks.some((c) => !c.passed && c.severity === 'BLOCK');
  const afterApproval = ['APPROVED', 'ISSUING', 'ISSUED'].includes(d.status);
  const rejected = d.status === 'REJECTED' || d.status === 'CANCELLED';
  return [
    { title: 'Request submitted', note: `${d.requestedByEmail || 'system'}`, state: 'done', at: d.createdAt },
    { title: 'Policy checks', note: `${d.policy.checks.filter((c) => c.passed).length} of ${d.policy.checks.length} passed (names, key, issuer, placements, CAA).`, state: failedPolicy ? 'failed' : 'done' },
    {
      title: 'Product assigned',
      note: d.productName ? `Product: ${d.productName}` : 'An admin must assign the name to a product before approval.',
      state: d.status === 'PENDING_ASSIGNMENT' ? 'waiting' : 'done',
    },
    {
      title: `Approval (${d.approvalsReceived} of ${d.approvalsRequired})`,
      note: d.status === 'PENDING_APPROVAL' ? 'Waiting for an approver.' : rejected ? `Request ${d.status.toLowerCase()}.` : undefined,
      state: afterApproval ? 'done' : d.status === 'PENDING_APPROVAL' ? 'waiting' : rejected ? 'failed' : 'todo',
      at: d.approvals[0]?.createdAt,
    },
  ];
}

const Row: React.FC<{ s: Step; last: boolean }> = ({ s, last }) => (
  <li className="flex gap-3">
    <div className="flex flex-col items-center">
      <span className="mt-0.5">{ICON[s.state]}</span>
      {!last && <span className={`w-px flex-1 my-1 ${s.state === 'done' ? 'bg-emerald-300' : 'bg-slate-200'}`} />}
    </div>
    <div className="pb-3 min-w-0">
      <div className={`text-xs font-bold ${s.state === 'todo' ? 'text-slate-400' : 'text-slate-900'}`}>
        {s.title}
        {s.at && <span className="ml-2 font-normal text-slate-500">{fmt(s.at)}</span>}
      </div>
      {s.note && <div className={`text-[11px] break-words ${s.state === 'todo' ? 'text-slate-400' : 'text-slate-600'}`}>{s.note}</div>}
    </div>
  </li>
);

export const RequestTimeline: React.FC<{ d: CertificateRequestDetail }> = ({ d }) => {
  const head = [...requestSteps(d), ...(d.placements.length ? [] : [heldStep(d)])];
  return (
    <section className="space-y-2" data-testid="request-timeline">
      <h4 className="text-xs font-extrabold text-slate-900">Progress</h4>
      <ol>
        {head.map((s, i) => <Row key={s.title} s={s} last={i === head.length - 1 && d.placements.length === 0} />)}
      </ol>
      {d.placements.map((p) => {
        const steps = placementSteps(d, p);
        return (
          <div key={p.id} className="rounded-2xl border border-slate-200 p-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 mb-2">Placement {p.label}</div>
            <ol>{steps.map((s, i) => <Row key={s.title} s={s} last={i === steps.length - 1} />)}</ol>
            {p.status === 'FAILED' && p.errorMessage && <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2 break-words">{p.errorMessage}</div>}
          </div>
        );
      })}
    </section>
  );
};
