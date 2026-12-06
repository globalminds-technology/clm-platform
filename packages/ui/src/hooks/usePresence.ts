import * as React from 'react';

/**
 * Keeps a component mounted while it plays its exit animation.
 *
 * Because the "visible" flag is flipped inside a double requestAnimationFrame,
 * the browser registers the enter transition and animates it. Re-opening while
 * an exit is in flight cancels the unmount timer, so the animation reverses
 * smoothly instead of snapping.
 */
export function usePresence(open: boolean, exitMs = 140) {
  const [mounted, setMounted] = React.useState(open);
  // Always start hidden, even when `open` is true on first render, so the
  // browser paints the start state before the enter transition begins.
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (open) {
      setMounted(true);
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
    } else {
      setVisible(false);
      timer = setTimeout(() => setMounted(false), exitMs);
    }

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (timer) clearTimeout(timer);
    };
  }, [open, exitMs]);

  return { mounted, visible };
}
