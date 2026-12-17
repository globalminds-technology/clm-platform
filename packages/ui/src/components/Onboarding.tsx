import * as React from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Loader2, X } from 'lucide-react';
import { cn } from '../utils/cn';
import { DURATION, EASE_OUT, prefersReducedMotion } from '../utils/motion';

/* -------------------------------------------------------------------------- */
/* Shared onboarding building blocks: one look for every portal.              */
/*   WizardShell   full-screen, step-by-step setup (left story, right task)   */
/*   WizardFooter  Back / main action / Skip, always in the same places       */
/*   ChecklistCard "Getting started" tasks with a progress bar                */
/*   EmptyState    an empty page that says what it is for and what to do      */
/* -------------------------------------------------------------------------- */

/** Fades and lifts its children in when `deps` change (e.g. a new step). */
const EnterTransition: React.FC<{ children: React.ReactNode; stepKey: React.Key; className?: string }> = ({
  children,
  stepKey,
  className,
}) => {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
    el.animate(
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: DURATION.slow, easing: EASE_OUT },
    );
  }, [stepKey]);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
};

export interface WizardShellProps {
  /** 0-based index of the step on screen. */
  currentStep: number;
  totalSteps: number;
  /** Left panel: brand, what the user has achieved so far. Hidden on small screens. */
  aside?: React.ReactNode;
  /** Small text above the step counter, e.g. the product name. */
  eyebrow?: string;
  /** Top-right text, e.g. "Hello Ashok". */
  greeting?: string;
  /** Shows a close (X) button; use for "Skip setup". */
  onClose?: () => void;
  closeLabel?: string;
  children: React.ReactNode;
}

export const WizardShell: React.FC<WizardShellProps> = ({
  currentStep,
  totalSteps,
  aside,
  eyebrow,
  greeting,
  onClose,
  closeLabel = 'Skip setup',
  children,
}) => {
  // Escape closes, like every other dialog in the portals.
  React.useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Keep the page behind still while the wizard is open.
  React.useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Setup, step ${currentStep + 1} of ${totalSteps}`}
      className="fixed inset-0 z-[60] flex bg-white"
    >
      {aside && (
        <aside className="hidden lg:flex w-[38%] max-w-[520px] flex-col justify-between bg-brand-gradient text-white p-10 xl:p-14">
          {aside}
        </aside>
      )}

      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        <header className="flex items-center justify-between px-6 sm:px-10 pt-6">
          <div className="text-xs font-bold text-slate-500">{greeting}</div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {closeLabel}
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </header>

        <div className="flex-1 flex items-start sm:items-center justify-center px-6 sm:px-10 py-8">
          <div className="w-full max-w-xl">
            <div className="mb-8">
              {eyebrow && <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 mb-1">{eyebrow}</div>}
              <div className="text-xs font-semibold text-slate-500">
                Step {currentStep + 1} of {totalSteps}
              </div>
              <div className="mt-2 flex gap-1.5" aria-hidden="true">
                {Array.from({ length: totalSteps }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-1.5 rounded-full transition-all duration-300',
                      i < currentStep ? 'w-6 bg-emerald-500' : i === currentStep ? 'w-10 bg-indigo-600' : 'w-6 bg-slate-200',
                    )}
                  />
                ))}
              </div>
            </div>

            <EnterTransition stepKey={currentStep}>{children}</EnterTransition>
          </div>
        </div>
      </main>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export interface WizardStepHeaderProps {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
}

export const WizardStepHeader: React.FC<WizardStepHeaderProps> = ({ icon, title, description }) => (
  <div className="mb-6">
    {icon && (
      <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
        {icon}
      </div>
    )}
    <h2 className="text-2xl sm:text-[28px] leading-tight font-extrabold tracking-tight text-slate-900">{title}</h2>
    {description && <p className="mt-2 text-sm leading-relaxed text-slate-500">{description}</p>}
  </div>
);

export interface WizardFooterProps {
  onBack?: () => void;
  primaryLabel: string;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  primaryLoading?: boolean;
  /** Optional quieter action next to the main one, e.g. "Do this later". */
  secondaryLabel?: string;
  onSecondary?: () => void;
}

export const WizardFooter: React.FC<WizardFooterProps> = ({
  onBack,
  primaryLabel,
  onPrimary,
  primaryDisabled,
  primaryLoading,
  secondaryLabel,
  onSecondary,
}) => (
  <div className="mt-8 flex flex-wrap items-center gap-3">
    {onBack && (
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-11 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>
    )}
    <button
      type="button"
      onClick={onPrimary}
      disabled={primaryDisabled || primaryLoading}
      className="inline-flex h-11 min-w-[140px] items-center justify-center gap-2 rounded-xl bg-brand-gradient px-6 text-sm font-bold text-white shadow-brand hover:shadow-brand-lg hover:-translate-y-px transition-all disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
    >
      {primaryLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {primaryLabel}
      {!primaryLoading && <ArrowRight className="h-4 w-4" />}
    </button>
    {secondaryLabel && onSecondary && (
      <button
        type="button"
        onClick={onSecondary}
        className="h-11 rounded-xl px-4 text-sm font-semibold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
      >
        {secondaryLabel}
      </button>
    )}
  </div>
);

/* ------------------------------ Checklist card ----------------------------- */

export interface ChecklistItem {
  id: string;
  title: string;
  description?: string;
  done: boolean;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ChecklistCardProps {
  title: string;
  subtitle?: string;
  items: ChecklistItem[];
  onHide?: () => void;
  className?: string;
}

export const ChecklistCard: React.FC<ChecklistCardProps> = ({ title, subtitle, items, onHide, className }) => {
  const doneCount = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  // The first unfinished task is the suggested next step.
  const nextId = items.find((i) => !i.done)?.id;

  return (
    <section
      aria-label={title}
      className={cn('rounded-[24px] border border-slate-100 bg-white p-5 sm:p-6 shadow-[0_10px_30px_-4px_rgba(15,23,42,0.04)]', className)}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-extrabold tracking-tight text-slate-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-bold text-slate-700">
            {doneCount} of {items.length} done
          </span>
          {onHide && (
            <button
              type="button"
              onClick={onHide}
              aria-label="Hide getting started"
              title="Hide"
              className="h-7 w-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-[width] duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ul className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        {items.map((item) => {
          const isNext = item.id === nextId;
          return (
            <li
              key={item.id}
              className={cn(
                'flex flex-col rounded-2xl border p-4 transition-colors',
                item.done
                  ? 'border-emerald-100 bg-emerald-50/50'
                  : isNext
                    ? 'border-indigo-200 bg-indigo-50/40 ring-1 ring-indigo-100'
                    : 'border-slate-100 bg-slate-50/40',
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'h-6 w-6 rounded-full flex items-center justify-center shrink-0',
                    item.done ? 'bg-emerald-500 text-white' : 'bg-white border border-slate-200 text-slate-500',
                  )}
                >
                  {item.done ? <Check className="h-3.5 w-3.5" /> : item.icon}
                </span>
                <span className={cn('text-[13px] font-bold', item.done ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-900')}>
                  {item.title}
                </span>
              </div>
              {item.description && <p className="mt-2 text-xs leading-relaxed text-slate-500">{item.description}</p>}
              {!item.done && item.actionLabel && item.onAction && (
                <button
                  type="button"
                  onClick={item.onAction}
                  className={cn(
                    'mt-3 self-start inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer',
                    isNext ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'text-indigo-600 hover:bg-indigo-50',
                  )}
                >
                  {item.actionLabel}
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/* ------------------------------- Empty state ------------------------------- */

/**
 * An example of the finished result, tilted into the bottom-right corner (wide screens).
 * The parent needs `relative overflow-hidden` and enough height.
 */
export const CornerPreview: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute hidden xl:block right-[-50px] bottom-[-20px] w-[440px] [perspective:1800px]"
  >
    <div className="origin-bottom-right [transform:rotateX(42deg)_rotateZ(-20deg)] drop-shadow-[0_30px_40px_rgba(15,23,42,0.35)]">
      {children}
    </div>
  </div>
);

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
}

export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: React.ReactNode;
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  className?: string;
  /** compact: inside a card or table; page: fills a whole page section. */
  size?: 'compact' | 'page';
  /** An example of the finished result, shown tilted in the bottom-right corner (wide screens). */
  preview?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  secondaryAction,
  className,
  size = 'page',
  preview,
}) => (
  <div
    className={cn(
      'relative flex flex-col items-center justify-center text-center',
      size === 'page' ? 'py-16 px-6' : 'py-10 px-4',
      preview && 'overflow-hidden xl:min-h-[440px]',
      className,
    )}
  >
    {preview && <CornerPreview>{preview}</CornerPreview>}
    <div className="relative z-10 mb-5">
      <div className="absolute inset-0 rounded-3xl bg-indigo-200/40 blur-xl" aria-hidden="true" />
      <div className="relative flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-50 to-blue-50 text-indigo-600 border border-indigo-100">
        {icon}
      </div>
    </div>
    <h3 className="relative z-10 text-lg font-extrabold tracking-tight text-slate-900">{title}</h3>
    <p className="relative z-10 mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">{description}</p>
    {(action || secondaryAction) && (
      <div className="relative z-10 mt-6 flex flex-wrap items-center justify-center gap-2">
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-gradient px-5 text-sm font-bold text-white shadow-brand hover:-translate-y-px transition-all cursor-pointer"
          >
            {action.icon}
            {action.label}
          </button>
        )}
        {secondaryAction && (
          <button
            type="button"
            onClick={secondaryAction.onClick}
            className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {secondaryAction.icon}
            {secondaryAction.label}
          </button>
        )}
      </div>
    )}
  </div>
);

/* -------------------------------------------------------------------------- */
/*   FeatureIntro  a full-page "first time here" hero for an empty feature     */
/* -------------------------------------------------------------------------- */
