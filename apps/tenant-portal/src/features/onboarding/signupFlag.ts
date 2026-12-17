/**
 * The setup wizard opens by itself only right after a company signs up. Sign-up sets this
 * flag for the browser tab (it survives the reload some sign-up paths do); the app reads
 * and clears it once. A normal sign-in never sets it, so returning users are not
 * interrupted; they can still open the wizard from the Getting started list.
 */
const KEY = 'clm.onboarding.justSignedUp';

export function markJustSignedUp(): void {
  try {
    sessionStorage.setItem(KEY, '1');
  } catch {
    // storage blocked: the user can still start setup from the dashboard
  }
}

/** Reads the flag without clearing it (safe to call more than once). */
export function peekJustSignedUp(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function takeJustSignedUp(): boolean {
  try {
    const set = sessionStorage.getItem(KEY) === '1';
    sessionStorage.removeItem(KEY);
    return set;
  } catch {
    return false;
  }
}
