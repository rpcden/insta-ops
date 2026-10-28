import { createFileRoute, Link, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { Home, BarChart3, User, Bell } from "lucide-react";
import { usePushNotifications } from "@/hooks/use-push-notifications";
import { supabase } from "@/integrations/supabase/client";
import { hasAppAccess } from "@/lib/signup-access";
import { normalizeAppRole } from "@/lib/roles";
import { canViewReports, useLiveSync, useMe } from "@/lib/ops";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user;
    if (!user) throw redirect({ to: "/auth" });

    const { data: roleRows, error } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    if (error) throw error;
    const roles = (roleRows ?? []).map((x) => normalizeAppRole(x.role));
    const onboarding = location.pathname.startsWith("/onboarding");

    if (!hasAppAccess(roles) && !onboarding) {
      throw redirect({ to: "/onboarding/pending" });
    }
    if (hasAppAccess(roles) && onboarding) {
      throw redirect({ to: "/home" });
    }
  },
  component: Layout,
});

function Layout() {
  useLiveSync();
  const me = useMe();
  // Register FCM as soon as the authenticated shell mounts (do not wait for full `useMe` profile load).
  usePushNotifications(true);
  const onboardingOnly = useRouterState({ select: (s) => s.location.pathname.startsWith("/onboarding") });
  if (onboardingOnly) {
    return <Outlet />;
  }
  const items = [
    { to: "/home", label: "Home", icon: Home },
    ...(me.data && canViewReports(me.data) ? [{ to: "/reports" as const, label: "Reports", icon: BarChart3 }] : []),
    { to: "/notifications", label: "Alerts", icon: Bell },
    { to: "/profile", label: "Profile", icon: User },
  ];
  const navCols = items.length;
  return (
    <div className="mx-auto min-h-screen max-w-2xl pb-24">
      <Outlet />
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-surface/95 backdrop-blur">
        <div className={`mx-auto grid max-w-2xl grid-cols-${navCols}`} style={{ gridTemplateColumns: `repeat(${navCols}, minmax(0, 1fr))` }}>
          {items.map((it) => (
            <Link
              key={it.to}
              to={it.to}
              className="relative flex flex-col items-center gap-1 pt-2.5 pb-1 text-[11px] font-medium text-muted-foreground"
              activeProps={{ className: "text-primary" }}
            >
              <it.icon className="h-5 w-5" />
              {it.label}
            </Link>
          ))}
        </div>
      </nav>
      {me.data?.isAdmin && (
        <p className="fixed top-2 right-2 z-50 rounded-full bg-primary/20 px-2 py-0.5 text-[10px] font-semibold text-primary">
          Admin
        </p>
      )}
    </div>
  );
}
