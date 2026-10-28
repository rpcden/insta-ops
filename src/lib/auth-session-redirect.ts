import { supabase } from "@/integrations/supabase/client";
import { resolvePostAuthPath } from "@/lib/app-access";
import { shouldDeferAuthenticatedRedirect } from "@/lib/auth-flow";
import { ensureAuthBootstrapped } from "@/lib/auth-bootstrap.client";

export type AuthSessionRedirectNavigate = (options: { to: string; replace: boolean }) => void;

/**
 * Auth layout: redirect signed-in users away from sign-in — unless they are in email confirm or password recovery.
 */
export async function redirectAuthenticatedUserIfAllowed(
  pathname: string,
  navigate: AuthSessionRedirectNavigate,
): Promise<boolean> {
  if (shouldDeferAuthenticatedRedirect(pathname)) {
    return false;
  }
  const session = await ensureAuthBootstrapped();
  if (!session) {
    return false;
  }
  const dest = await resolvePostAuthPath();
  navigate({ to: dest, replace: true });
  return true;
}

/** Auth layout redirects — exclude TOKEN_REFRESHED/USER_UPDATED to avoid navigation storms. */
export const AUTH_LAYOUT_SESSION_EVENTS = new Set(["SIGNED_IN", "INITIAL_SESSION"]);
