import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '../utils/cn';
import { usePresence } from '../hooks/usePresence';
import { DURATION, EASE_IN, EASE_OUT, prefersReducedMotion } from '../utils/motion';

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: 'md' | 'lg' | 'xl' | '2xl';
  className?: string;
}

export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'lg',
  className,
}) => {
  const { mounted, visible } = usePresence(isOpen, DURATION.fast);
  const reduced = prefersReducedMotion();
  const titleId = React.useId();
  const descriptionId = React.useId();

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = previousOverflow;
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
    return undefined;
  }, [isOpen, onClose]);

  if (!mounted) return null;

  const widthClasses = {
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden" style={{ pointerEvents: visible ? 'auto' : 'none' }}>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
        style={{
          opacity: visible ? 1 : 0,
          transition: reduced ? 'none' : `opacity ${visible ? DURATION.base : DURATION.fast}ms ${visible ? EASE_OUT : EASE_IN}`,
        }}
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 flex w-full max-w-full pl-4 sm:pl-10">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descriptionId : undefined}
          className={cn(
            'w-full bg-white shadow-2xl flex flex-col border-l border-slate-100',
            widthClasses[width],
            className,
          )}
          style={{
            transform: visible ? 'translateX(0)' : 'translateX(100%)',
            transition: reduced ? 'none' : `transform ${visible ? DURATION.base : DURATION.fast}ms ${visible ? EASE_OUT : EASE_IN}`,
          }}
        >
          {/* Header */}
          <div className="px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/50">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-extrabold text-[#0F172A] tracking-tight break-words">{title}</h2>
              {description && <p id={descriptionId} className="text-xs text-slate-500 mt-0.5">{description}</p>}
            </div>
            <button
              onClick={onClose}
              className="h-8 w-8 shrink-0 rounded-full bg-white hover:bg-slate-100 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-colors border border-slate-200/60 shadow-xs"
              aria-label="Close panel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">{children}</div>

          {/* Optional Footer */}
          {footer && (
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-end gap-3">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

