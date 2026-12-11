import { useToasts } from './toast-store';
import { Toast } from './Toast';
import { DURATION, EASE_OUT, prefersReducedMotion } from '../../utils/motion';
import { useShortLandscape } from '../../hooks/usePhoneLayout';

export interface ToasterProps {
  position?: 'top-right' | 'top-center' | 'bottom-right' | 'bottom-left';
}

export function Toaster({ position = 'bottom-right' }: ToasterProps) {
  const toasts = useToasts();
  const shortLandscape = useShortLandscape();

  if (toasts.length === 0) return null;

  const positionClasses = {
    'top-right': 'top-4 left-4 right-4 md:left-auto md:w-full md:max-w-md flex-col items-end',
    'top-center':
      'top-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md flex-col items-center',
    'bottom-right':
      'bottom-[calc(74px+env(safe-area-inset-bottom))] md:bottom-4 left-4 right-4 md:left-auto md:w-full md:max-w-md flex-col-reverse items-end',
    'bottom-left':
      'bottom-[calc(74px+env(safe-area-inset-bottom))] md:bottom-4 left-4 right-4 md:right-auto md:w-full md:max-w-md flex-col-reverse items-start',
  };

  const reduced = prefersReducedMotion();

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className={`fixed z-[9999] pointer-events-none flex gap-3 ${positionClasses[position]}`}
      style={{
        transition: reduced ? 'none' : `gap ${DURATION.move}ms ${EASE_OUT}`,
        bottom: shortLandscape ? 'calc(45px + 0.75rem + env(safe-area-inset-bottom, 0px))' : undefined,
      }}
    >
      {toasts.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  );
}
