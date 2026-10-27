import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { resolvePostAuthPath } from "@/lib/app-access";

export const Route = createFileRoute("/auth")({
  component: AuthLayout,
});

/** Layout for /auth/* — child routes (sign-in, signup, forgot password, etc.) render in Outlet. */
function AuthLayout() {
  const navigate = useNavigate();

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) navigate({ to: await resolvePostAuthPath(), replace: true });
    })();
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (s && e === "SIGNED_IN") {
        void resolvePostAuthPath().then((to) => navigate({ to, replace: true }));
      }
    });
    return () => data.subscription.unsubscribe();
  }, [navigate]);

  return <Outlet />;
}
