import { useToasts } from './toast-store';
import { Toast } from './Toast';
import { DURATION, EASE_OUT, prefersReducedMotion } from '../../utils/motion';

export interface ToasterProps {
  position?: 'top-right' | 'top-center' | 'bottom-right' | 'bottom-left';
}

export function Toaster({ position = 'bottom-right' }: ToasterProps) {
  const toasts = useToasts();

  if (toasts.length === 0) return null;

  const positionClasses = {
    'top-right': 'top-4 right-4 flex-col items-end',
    'top-center': 'top-4 left-1/2 -translate-x-1/2 flex-col items-center',
    'bottom-right':
      'bottom-[calc(74px+env(safe-area-inset-bottom))] md:bottom-4 right-4 flex-col-reverse items-end',
    'bottom-left':
      'bottom-[calc(74px+env(safe-area-inset-bottom))] md:bottom-4 left-4 flex-col-reverse items-start',
  };

  const reduced = prefersReducedMotion();

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className={`fixed z-[9999] pointer-events-none flex gap-3 max-w-md w-full px-4 sm:px-0 ${positionClasses[position]}`}
      style={{
        transition: reduced ? 'none' : `gap ${DURATION.move}ms ${EASE_OUT}`,
      }}
    >
      {toasts.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  );
}
