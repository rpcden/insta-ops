import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { Home, Wallet, BarChart3, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useFunding, useLiveSync, useMe } from "@/lib/ops";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: Layout,
});

function Layout() {
  useLiveSync();
  const me = useMe();
  const funding = useFunding();
  const canHandle = me.data?.isAdmin || me.data?.has("funding_manager");
  const pending = canHandle ? (funding.data ?? []).filter((r) => r.status === "pending").length : 0;
  const items = [
    { to: "/home", label: "Home", icon: Home },
    { to: "/funding", label: "Funding", icon: Wallet, badge: pending },
    { to: "/reports", label: "Reports", icon: BarChart3 },
    { to: "/profile", label: "Profile", icon: User },
  ] as const;
  return (
    <div className="mx-auto min-h-screen max-w-2xl pb-24">
      <Outlet />
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-surface/95 backdrop-blur">
        <div className="mx-auto grid max-w-2xl grid-cols-4">
          {items.map((it) => (
            <Link
              key={it.to}
              to={it.to}
              className="relative flex flex-col items-center gap-1 pt-2.5 pb-1 text-[11px] font-medium text-muted-foreground"
              activeProps={{ className: "text-primary" }}
            >
              <it.icon className="h-5 w-5" />
              {it.label}
              {"badge" in it && it.badge > 0 && (
                <span className="absolute top-1.5 left-1/2 ml-2 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] font-bold text-destructive-foreground">
                  {it.badge}
                </span>
              )}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
