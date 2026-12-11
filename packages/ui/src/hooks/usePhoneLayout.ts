import * as React from 'react';

/** Narrow screens: the sidebar never fits. */
export const NARROW_QUERY = '(max-width: 767px)';

/**
 * A phone turned sideways. Wide enough for `md`, but only ~390px tall, so a
 * sidebar would leave no room for content and its logout would sit off-screen.
 */
export const SHORT_LANDSCAPE_QUERY =
  '(orientation: landscape) and (max-height: 520px) and (pointer: coarse)';

/** Either way, the phone shell (bottom tabs) is the right navigation. */
export const PHONE_LAYOUT_QUERY = `${NARROW_QUERY}, ${SHORT_LANDSCAPE_QUERY}`;

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = React.useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );

  React.useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}

export function usePhoneLayout(): boolean {
  return useMediaQuery(PHONE_LAYOUT_QUERY);
}

/**
 * Short landscape needs its own layout rules: vertical space is the scarce
 * resource, so headers stay on one row instead of stacking.
 */
export function useShortLandscape(): boolean {
  return useMediaQuery(SHORT_LANDSCAPE_QUERY);
}
