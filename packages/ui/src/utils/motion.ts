/**
 * Shared motion primitives.
 *
 * All animation in the CLM portals uses CSS transitions (interruptible by
 * nature) or the Web Animations API. No external animation library is
 * required.
 *
 * The easing curves mirror a critically-damped spring: fast out of the gate,
 * gentle on arrival, no overshoot.
 */

import type { CSSProperties } from 'react';

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'; // ~spring, arrival
export const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)'; // leaving
export const EASE_IN_OUT = 'cubic-bezier(0.65, 0, 0.35, 1)';

export const DURATION = {
  fast: 140,
  base: 220,
  slow: 320,
  move: 260, // layout / pill / indicator travelling
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Transition shorthand that collapses to ~0ms when reduced motion is on. */
export function transition(
  properties: string,
  duration: number = DURATION.base,
  easing: string = EASE_OUT,
): string {
  if (prefersReducedMotion()) return 'none';
  return properties
    .split(',')
    .map((p) => `${p.trim()} ${duration}ms ${easing}`)
    .join(', ');
}

/** The transform/opacity starting state for an entering element. */
export const enterFrom = (opts: { y?: number; scale?: number } = {}): CSSProperties => ({
  opacity: 0,
  transform: `translateY(${opts.y ?? 6}px) scale(${opts.scale ?? 0.97})`,
  transformOrigin: 'var(--ui-origin, center)',
});

export const enterTo: CSSProperties = {
  opacity: 1,
  transform: 'translateY(0) scale(1)',
};
