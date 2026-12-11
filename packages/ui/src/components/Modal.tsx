import * as React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../utils/cn';
import { usePresence } from '../hooks/usePresence';
import { DURATION, EASE_IN, EASE_OUT, prefersReducedMotion } from '../utils/motion';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidth = 'md',
  className,
}) => {
  const { mounted, visible } = usePresence(isOpen, DURATION.fast);
  const reduced = prefersReducedMotion();
  const titleId = React.useId();
  const descriptionId = React.useId();

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!mounted) return null;

  const maxWidthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
  };

  const modalContent = (
    <div
      className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 sm:p-6"
      style={{
        opacity: visible ? 1 : 0,
        transition: reduced ? 'none' : `opacity ${visible ? DURATION.base : DURATION.fast}ms ${visible ? EASE_OUT : EASE_IN}`,
        pointerEvents: visible ? 'auto' : 'none',
      }}
    >
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
        style={{
          opacity: visible ? 1 : 0,
          transition: reduced ? 'none' : `opacity ${visible ? DURATION.base : DURATION.fast}ms ${visible ? EASE_OUT : EASE_IN}`,
        }}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={cn(
          'w-full max-h-[90vh] flex flex-col bg-white rounded-[28px] border border-slate-100 shadow-[0_20px_50px_rgba(15,23,42,0.12)] p-6 space-y-4 overflow-hidden relative z-10',
          maxWidthClasses[maxWidth],
          className,
        )}
        style={{
          opacity: visible ? 1 : 0,
          transform: visible ? 'scale(1)' : 'scale(0.95) translateY(8px)',
          transition: reduced ? 'none' : `opacity ${visible ? DURATION.base : DURATION.fast}ms ${visible ? EASE_OUT : EASE_IN}, transform ${visible ? DURATION.base : DURATION.fast}ms ${visible ? EASE_OUT : EASE_IN}`,
        }}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 shrink-0">
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-extrabold text-[#0F172A] tracking-tight break-words">{title}</h3>
            {description && <p id={descriptionId} className="text-xs text-slate-500 mt-0.5">{description}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="h-8 w-8 rounded-full bg-slate-50 hover:bg-slate-100 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto pr-1">{children}</div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};

