import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { AuthBootstrappingScreen } from "@/components/auth/AuthBootstrappingScreen";
import { useAuthBootstrap } from "@/hooks/use-auth-bootstrap";
import { supabase } from "@/integrations/supabase/client";
import { resolvePostAuthPath } from "@/lib/app-access";
import {
  markPasswordRecoveryPending,
  shouldDeferAuthenticatedRedirect,
} from "@/lib/auth-flow";
import { AUTH_LAYOUT_SESSION_EVENTS, redirectAuthenticatedUserIfAllowed } from "@/lib/auth-session-redirect";

export const Route = createFileRoute("/auth")({
  component: AuthLayout,
});

/** Layout for /auth/* — child routes render in Outlet. Recovery and confirm defer auto-redirect. */
function AuthLayout() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const auth = useAuthBootstrap();

  useEffect(() => {
    if (!auth.ready) return;
    void redirectAuthenticatedUserIfAllowed(pathname, (opts) => navigate(opts));

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) return;

      if (event === "PASSWORD_RECOVERY") {
        markPasswordRecoveryPending();
        return;
      }

      const currentPath =
        typeof window !== "undefined" ? window.location.pathname : pathname;
      if (shouldDeferAuthenticatedRedirect(currentPath)) {
        return;
      }

      if (AUTH_LAYOUT_SESSION_EVENTS.has(event)) {
        void resolvePostAuthPath().then((to) => navigate({ to, replace: true }));
      }
    });
    return () => data.subscription.unsubscribe();
  }, [navigate, pathname, auth.ready]);

  if (!auth.ready) {
    return <AuthBootstrappingScreen />;
  }

  if (auth.session && !shouldDeferAuthenticatedRedirect(pathname)) {
    return <AuthBootstrappingScreen />;
  }

  return <Outlet />;
}
