import * as React from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, Info } from 'lucide-react';
import { cn } from '../utils/cn';

export interface TooltipProps {
  content: React.ReactNode;
  children?: React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  delayMs?: number;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = 'top',
  className,
  delayMs = 150,
}) => {
  const [isVisible, setIsVisible] = React.useState(false);
  const [coords, setCoords] = React.useState<{ top: number; left: number; arrowLeft: number }>({
    top: 0,
    left: 0,
    arrowLeft: 128,
  });
  const triggerRef = React.useRef<HTMLDivElement>(null);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateCoords = React.useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const tooltipWidth = 256; // w-64
    const centerX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - tooltipWidth - 12, centerX - tooltipWidth / 2));
    const arrowLeft = Math.max(14, Math.min(tooltipWidth - 14, centerX - clampedLeft));

    let top = rect.bottom + 8;
    if (position === 'top') {
      top = rect.top - 8;
    } else if (position === 'left' || position === 'right') {
      top = rect.top + rect.height / 2;
    }

    setCoords({ top, left: clampedLeft, arrowLeft });
  }, [position]);

  const show = () => {
    updateCoords();
    timeoutRef.current = setTimeout(() => {
      updateCoords();
      setIsVisible(true);
    }, delayMs);
  };

  const hide = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setIsVisible(false);
  };

  React.useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  const tooltipEl =
    isVisible && typeof document !== 'undefined'
      ? createPortal(
        <div
          role="tooltip"
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            transform:
              position === 'top'
                ? 'translateY(-100%)'
                : position === 'left' || position === 'right'
                  ? 'translateY(-50%)'
                  : undefined,
          }}
          className={cn(
            'pointer-events-none z-[99999] whitespace-normal rounded-xl bg-slate-900/95 backdrop-blur-sm p-3 text-xs font-normal text-slate-100 shadow-2xl border border-slate-700/80 w-64 text-left leading-relaxed animate-in fade-in-0 zoom-in-95 normal-case tracking-normal',
            className,
          )}
        >
          {content}
          {(position === 'top' || position === 'bottom') && (
            <span
              style={{ left: coords.arrowLeft, transform: 'translateX(-50%)' }}
              className={cn(
                'absolute w-0 h-0 border-solid',
                position === 'top'
                  ? 'top-full border-t-slate-900 border-x-transparent border-b-transparent border-t-[5px] border-x-[5px]'
                  : 'bottom-full border-b-slate-900 border-x-transparent border-t-transparent border-b-[5px] border-x-[5px]',
              )}
            />
          )}
        </div>,
        document.body,
      )
      : null;

  return (
    <div
      ref={triggerRef}
      className="relative inline-flex items-center"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {tooltipEl}
    </div>
  );
};

export interface InfoBubbleProps {
  title?: string;
  content: React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  iconClassName?: string;
  variant?: 'help' | 'info';
}

export const InfoBubble: React.FC<InfoBubbleProps> = ({
  title,
  content,
  position = 'bottom',
  className,
  iconClassName,
  variant = 'help',
}) => {
  const IconComponent = variant === 'info' ? Info : HelpCircle;
  return (
    <Tooltip
      content={
        title ? (
          <div>
            <div className="font-bold text-white mb-0.5">{title}</div>
            <div>{content}</div>
          </div>
        ) : (
          content
        )
      }
      position={position}
      className={className}
    >
      <span className="inline-flex cursor-help text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors ml-1 align-middle">
        <IconComponent className={cn('h-3.5 w-3.5', iconClassName)} />
      </span>
    </Tooltip>
  );
};
