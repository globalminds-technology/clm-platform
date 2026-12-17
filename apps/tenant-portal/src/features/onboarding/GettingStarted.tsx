import React, { useState } from 'react';
import { BellRing, ClipboardCheck, Eye, Globe, Package, PartyPopper, Server, UserPlus, X } from 'lucide-react';
import { Role, type Certificate, type Gateway, type User } from '@clm/shared-types';
import { ChecklistCard, type ChecklistItem } from '@clm/ui';
import { useAuth } from '../../context/AuthContext';
import type { OnboardingHook } from './useOnboarding';

export type GettingStartedTarget = 'wizard' | 'alerts' | 'substation' | 'invite' | 'product';

interface GettingStartedProps {
  onboarding: OnboardingHook;
  certs: Certificate[];
  gateways: Gateway[];
  members: User[];
  onGo: (target: GettingStartedTarget) => void;
}

/**
 * Dashboard "Getting started" list for the company admin. Each task ticks itself off from
 * real data, so it is always true; the card goes away once everything is done or when hidden.
 */
export const GettingStarted: React.FC<GettingStartedProps> = ({ onboarding, certs, gateways, members, onGo }) => {
  if (!onboarding.loaded || !onboarding.isSetupOwner || onboarding.checklistHidden) return null;

  const items: ChecklistItem[] = [
    {
      id: 'cert',
      title: 'Watch a certificate',
      description: 'Add a website and see when its certificate expires.',
      done: certs.length > 0,
      icon: <Globe className="h-3.5 w-3.5" />,
      actionLabel: 'Add website',
      onAction: () => onGo('wizard'),
    },
    {
      id: 'alerts',
      title: 'Turn on alerts',
      description: 'Get an email before anything expires.',
      done: Boolean(onboarding.alertEmail),
      icon: <BellRing className="h-3.5 w-3.5" />,
      actionLabel: 'Set up alerts',
      onAction: () => onGo('alerts'),
    },
    {
      id: 'substation',
      title: 'Connect a substation',
      description: 'Let renewals install themselves on your servers.',
      done: gateways.length > 0,
      icon: <Server className="h-3.5 w-3.5" />,
      actionLabel: 'Add substation',
      onAction: () => onGo('substation'),
    },
    {
      id: 'invite',
      title: 'Invite a teammate',
      description: 'Share the work: approvers, managers, auditors.',
      done: members.length > 1,
      icon: <UserPlus className="h-3.5 w-3.5" />,
      actionLabel: 'Invite',
      onAction: () => onGo('invite'),
    },
    {
      id: 'product',
      title: 'Create a product',
      description: 'Group an app\'s domains, approvers and budget.',
      done: onboarding.productCount > 0,
      icon: <Package className="h-3.5 w-3.5" />,
      actionLabel: 'Create product',
      onAction: () => onGo('product'),
    },
  ];

  if (items.every((i) => i.done)) return null;

  return (
    <ChecklistCard
      title="Getting started"
      subtitle="A few steps to get full value from CertFlow. They tick off by themselves as you go."
      items={items}
      onHide={onboarding.hideChecklist}
    />
  );
};

const ROLE_WELCOME: Partial<Record<Role, { title: string; text: string; cta?: { label: string; target: 'requests' | 'certificates' | 'audit' } }>> = {
  [Role.APPROVER]: {
    title: 'You approve certificate requests',
    text: 'When someone asks for a certificate for one of your products, it lands in your Approval inbox. Approve or reject it with a reason.',
    cta: { label: 'Open approval inbox', target: 'requests' },
  },
  [Role.CERT_MANAGER]: {
    title: 'You manage certificates',
    text: 'Create, import and renew certificates, and place them on substations. The Certificates page lists everything and what expires next.',
    cta: { label: 'Open certificates', target: 'certificates' },
  },
  [Role.CERT_CREATOR]: {
    title: 'You request certificates',
    text: 'Ask for a new certificate in Requests & Approvals, choose where it goes, and follow it until it is installed.',
    cta: { label: 'Request a certificate', target: 'requests' },
  },
  [Role.AUDITOR]: {
    title: 'You review and audit',
    text: 'You can see every certificate, its expiry and compliance, and the full audit log of who did what. You cannot change anything.',
    cta: { label: 'Open audit logs', target: 'audit' },
  },
};

/** A one-time welcome for invited users, saying what their role can do. Saved per user on this device. */
export const RoleWelcome: React.FC<{ onOpen: (target: 'requests' | 'certificates' | 'audit') => void }> = ({ onOpen }) => {
  const { currentUser, can } = useAuth();
  const key = currentUser ? `clm.welcome.dismissed.${currentUser.id}` : '';
  const [dismissed, setDismissed] = useState(() => {
    try {
      return !key || localStorage.getItem(key) === '1';
    } catch {
      return true;
    }
  });
  const role = currentUser?.role as Role | undefined;
  const content = role ? ROLE_WELCOME[role] : undefined;
  if (dismissed || !content || can('manageSettings')) return null;

  const close = () => {
    try {
      localStorage.setItem(key, '1');
    } catch {
      // private mode: it will show again next time
    }
    setDismissed(true);
  };

  const icon =
    role === Role.APPROVER ? <ClipboardCheck className="h-5 w-5" /> : role === Role.AUDITOR ? <Eye className="h-5 w-5" /> : <PartyPopper className="h-5 w-5" />;

  return (
    <section
      aria-label="Welcome"
      className="relative overflow-hidden rounded-[24px] border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-blue-50 p-5 sm:p-6"
    >
      <button
        type="button"
        onClick={close}
        aria-label="Dismiss welcome"
        className="absolute right-4 top-4 h-7 w-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-white transition-colors cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
      <div className="flex items-start gap-4 pr-8">
        <div className="h-11 w-11 shrink-0 rounded-2xl bg-white border border-indigo-100 text-indigo-600 flex items-center justify-center shadow-sm">
          {icon}
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
            Welcome{currentUser?.firstName ? `, ${currentUser.firstName}` : ''}
          </div>
          <h3 className="mt-0.5 text-base font-extrabold tracking-tight text-slate-900">{content.title}</h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">{content.text}</p>
          {content.cta && (
            <button
              type="button"
              onClick={() => {
                close();
                onOpen(content.cta!.target);
              }}
              className="mt-3 inline-flex h-9 items-center rounded-xl bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              {content.cta.label}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
