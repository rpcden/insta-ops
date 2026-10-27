/** Session-scoped flag: user must complete /auth/reset-password before normal app redirects apply. */
const PASSWORD_RECOVERY_PENDING_KEY = "instaops_password_recovery_pending";

export const AUTH_ROUTES_DEFER_SESSION_REDIRECT = ["/auth/confirm", "/auth/reset-password"] as const;

export function markPasswordRecoveryPending(): void {
  try {
    sessionStorage.setItem(PASSWORD_RECOVERY_PENDING_KEY, "1");
  } catch {
    /* sessionStorage unavailable */
  }
}

export function clearPasswordRecoveryPending(): void {
  try {
    sessionStorage.removeItem(PASSWORD_RECOVERY_PENDING_KEY);
  } catch {
    /* sessionStorage unavailable */
  }
}

export function isPasswordRecoveryPending(): boolean {
  try {
    return sessionStorage.getItem(PASSWORD_RECOVERY_PENDING_KEY) === "1";
  } catch {
    return false;
  }
}

export function urlIndicatesPasswordRecovery(href: string): boolean {
  const lower = href.toLowerCase();
  return lower.includes("type=recovery") || lower.includes("type%3drecovery");
}

/** True when an authenticated session must NOT trigger dashboard/onboarding redirect (recovery or confirm). */
export function shouldDeferAuthenticatedRedirect(pathname: string): boolean {
  if (AUTH_ROUTES_DEFER_SESSION_REDIRECT.includes(pathname as (typeof AUTH_ROUTES_DEFER_SESSION_REDIRECT)[number])) {
    return true;
  }
  return isPasswordRecoveryPending();
}
