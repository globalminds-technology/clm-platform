import * as React from 'react';
import { Loader2, WifiOff } from 'lucide-react';

/**
 * One calm banner when the server cannot be reached (it is starting, restarting or waking up),
 * instead of an error toast per request. Short blips never show it. Once the server answers
 * again, pages that had given up reload themselves.
 */
export const ConnectionBanner: React.FC = () => {
  const [down, setDown] = React.useState(false);
  const healthUrl = React.useRef('');
  const gaveUp = React.useRef(false);
  const downSince = React.useRef(0);

  React.useEffect(() => {
    let showTimer: ReturnType<typeof setTimeout> | undefined;
    const onEvent = (e: Event) => {
      const { state, healthUrl: url } = (e as CustomEvent<{ state: 'down' | 'up' | 'gave-up'; healthUrl: string }>).detail;
      healthUrl.current = url;
      if (state === 'down') {
        if (!downSince.current) {
          downSince.current = Date.now();
          showTimer = setTimeout(() => setDown(true), 2500); // ignore blips
        }
      } else if (state === 'gave-up') {
        gaveUp.current = true;
        setDown(true);
      } else {
        clearTimeout(showTimer);
        downSince.current = 0;
        setDown(false);
        if (gaveUp.current) window.location.reload();
      }
    };
    window.addEventListener('clm:server', onEvent);
    return () => {
      window.removeEventListener('clm:server', onEvent);
      clearTimeout(showTimer);
    };
  }, []);

  // While down, ask the server every 3 seconds; any answer means it is back.
  React.useEffect(() => {
    if (!down) return;
    const t = setInterval(async () => {
      try {
        await fetch(healthUrl.current, { mode: 'no-cors', cache: 'no-store' });
        downSince.current = 0;
        setDown(false);
        if (gaveUp.current) window.location.reload();
      } catch {
        /* still down */
      }
    }, 3000);
    return () => clearInterval(t);
  }, [down]);

  if (!down) return null;
  return (
    <div role="status" aria-live="polite" className="fixed top-3 left-1/2 z-[100] -translate-x-1/2 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 shadow-lg shadow-amber-900/10">
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>Can't reach the server right now. Reconnecting…</span>
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
    </div>
  );
};
