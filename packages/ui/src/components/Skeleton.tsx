import * as React from 'react';
import { cn } from '../utils/cn';

/**
 * Loading placeholders that copy the shape of what is loading: a table loads as a table,
 * a card as a card, tiles as tiles. Pick the one that matches the real layout.
 */

/** One grey pulsing block. Everything below is built from it. */
export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div aria-hidden="true" className={cn('animate-pulse rounded-lg bg-slate-200/70', className)} />
);

/**
 * Wraps a placeholder: tells screen readers it is loading and, if the wait gets long
 * (a sleeping server, a slow network), says so instead of looking frozen.
 */
export const SkeletonRegion: React.FC<{
  children: React.ReactNode;
  className?: string;
  /** Seconds before the "still working" note appears. */
  slowAfter?: number;
  label?: string;
}> = ({ children, className, slowAfter = 8, label = 'Loading' }) => {
  const [slow, setSlow] = React.useState(false);
  React.useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), slowAfter * 1000);
    return () => window.clearTimeout(t);
  }, [slowAfter]);
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}…</span>
      {children}
      {slow && (
        <p className="mt-3 text-center text-[11px] font-medium text-slate-400">
          Still working. The server can take a little longer to answer after a quiet period.
        </p>
      )}
    </div>
  );
};

/** Lines of text, the last one shorter. */
export const SkeletonLines: React.FC<{ lines?: number; className?: string }> = ({ lines = 3, className }) => (
  <div className={cn('space-y-2', className)}>
    {Array.from({ length: lines }).map((_, i) => (
      <Skeleton key={i} className={cn('h-3', i === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
    ))}
  </div>
);

/** A table: header row, then rows with a wider first column. */
export const SkeletonTable: React.FC<{
  rows?: number;
  columns?: number;
  header?: boolean;
  className?: string;
}> = ({ rows = 5, columns = 5, header = true, className }) => {
  const grid = { gridTemplateColumns: `1.6fr repeat(${Math.max(columns - 1, 1)}, 1fr)` };
  return (
    <SkeletonRegion className={className}>
      <div className="overflow-hidden">
        {header && (
          <div className="grid gap-4 border-b border-slate-100 pb-3" style={grid}>
            {Array.from({ length: columns }).map((_, c) => (
              <Skeleton key={c} className="h-2.5 w-16 bg-slate-200/50" />
            ))}
          </div>
        )}
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="grid items-center gap-4 border-b border-slate-50 py-3.5 last:border-0" style={grid}>
            {Array.from({ length: columns }).map((_, c) => (
              <Skeleton key={c} className={cn('h-3', c === 0 ? 'w-4/5' : c === columns - 1 ? 'h-5 w-16 rounded-full' : 'w-3/5')} />
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
};

/** A row of small stat tiles (a label over a big number). */
export const SkeletonStats: React.FC<{ count?: number; className?: string }> = ({ count = 4, className }) => (
  <SkeletonRegion className={className}>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-slate-100 bg-white p-4">
          <Skeleton className="h-2.5 w-20" />
          <Skeleton className="mt-3 h-6 w-12" />
        </div>
      ))}
    </div>
  </SkeletonRegion>
);

/** A white card: title bar, then lines. */
export const SkeletonCard: React.FC<{ lines?: number; className?: string }> = ({ lines = 3, className }) => (
  <SkeletonRegion className={cn('rounded-[24px] border border-slate-100 bg-white p-6 soft-card', className)}>
    <div className="flex items-center gap-3">
      <Skeleton className="h-10 w-10 rounded-xl" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3.5 w-1/3" />
        <Skeleton className="h-2.5 w-1/2 bg-slate-200/50" />
      </div>
    </div>
    <SkeletonLines lines={lines} className="mt-5" />
  </SkeletonRegion>
);

/** A grid of cards (plans, integrations, gateways). */
export const SkeletonCards: React.FC<{ count?: number; columns?: 2 | 3 | 4; className?: string }> = ({
  count = 3,
  columns = 3,
  className,
}) => (
  <SkeletonRegion className={className}>
    <div className={cn('grid grid-cols-1 gap-4', columns === 2 && 'md:grid-cols-2', columns === 3 && 'md:grid-cols-3', columns === 4 && 'md:grid-cols-2 xl:grid-cols-4')}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-slate-100 bg-white p-5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-11 w-11 rounded-xl" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
          <SkeletonLines lines={2} className="mt-4" />
          <Skeleton className="mt-5 h-8 w-24 rounded-xl" />
        </div>
      ))}
    </div>
  </SkeletonRegion>
);

/** A list of rows with a round icon and two lines. */
export const SkeletonList: React.FC<{ rows?: number; className?: string }> = ({ rows = 4, className }) => (
  <SkeletonRegion className={className}>
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-3">
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-2.5 w-2/3 bg-slate-200/50" />
          </div>
          <Skeleton className="h-5 w-14 rounded-full" />
        </div>
      ))}
    </div>
  </SkeletonRegion>
);

/** A form: labels over inputs. */
export const SkeletonForm: React.FC<{ fields?: number; className?: string }> = ({ fields = 4, className }) => (
  <SkeletonRegion className={className}>
    <div className="space-y-4">
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ))}
      <Skeleton className="h-10 w-32 rounded-xl" />
    </div>
  </SkeletonRegion>
);
