import * as React from 'react';
import { cn } from '../utils/cn';

export interface CardHeaderRowProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Title block: icon tile, heading text, info bubble. */
  heading: React.ReactNode;
  /** Supporting line under the heading. Hidden on very narrow cards. */
  subtitle?: React.ReactNode;
  /** Right-aligned controls: pills, badges, buttons. */
  actions?: React.ReactNode;
  /** Hairline divider underneath. Defaults to true. */
  divider?: boolean;
}

/**
 * The header strip for a card: heading on the left, controls on the right.
 *
 * On a phone the heading gets the full width and the controls drop onto the
 * next line instead of crushing the title — the failure mode this replaces was
 * a 122px pill wrapping into five stacked words at 390px.
 */
export const CardHeaderRow: React.FC<CardHeaderRowProps> = ({
  heading,
  subtitle,
  actions,
  divider = true,
  className,
  ...props
}) => (
  <div
    className={cn(
      'flex flex-wrap items-start justify-between gap-x-3 gap-y-2 pb-3',
      divider && 'border-b border-slate-100',
      className,
    )}
    {...props}
  >
    <div className="min-w-0 flex-1 basis-full sm:basis-3/4">
      <div className="flex min-w-0 items-center gap-x-2">{heading}</div>
      {subtitle ? (
        <p className="mt-1 text-xs leading-snug text-slate-500">{subtitle}</p>
      ) : null}
    </div>
    {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
  </div>
);

CardHeaderRow.displayName = 'CardHeaderRow';
