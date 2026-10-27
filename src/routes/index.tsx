import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { resolvePostAuthPath } from "@/lib/app-access";
import { shouldDeferAuthenticatedRedirect } from "@/lib/auth-flow";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "InstaOps Manager — Instagram account inventory" },
      { name: "description", content: "InstaOps — Instagram account inventory and operations." },
      { property: "og:title", content: "InstaOps Manager" },
      { property: "og:description", content: "Instagram account inventory and team operations." },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session && !shouldDeferAuthenticatedRedirect(window.location.pathname)) {
          navigate({ to: await resolvePostAuthPath(), replace: true });
          return;
        }
      } finally {
        setChecking(false);
      }
    })();
  }, [navigate]);

  if (checking) {
    return (
      <div className="hero-glow flex min-h-screen flex-col items-center justify-center px-6 text-center">
        <img src="/icon-192.png" alt="" width={72} height={72} className="rounded-2xl" />
        <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
      </div>
    );
  }

  return (
    <div className="hero-glow flex min-h-screen flex-col items-center justify-center px-6 py-10 text-center">
      <img src="/icon-192.png" alt="InstaOps" width={72} height={72} className="rounded-2xl" />
      <h1 className="mt-6 text-3xl font-semibold">InstaOps Manager</h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">
        Instagram account inventory and operations for your team.
      </p>
      <div className="mt-10 flex w-full max-w-sm flex-col gap-3">
        <Button asChild className="h-12 w-full rounded-xl text-base font-semibold">
          <Link to="/auth">Sign in</Link>
        </Button>
        <Button asChild variant="secondary" className="h-12 w-full rounded-xl text-base font-semibold">
          <Link to="/auth/signup">Sign up</Link>
        </Button>
      </div>
    </div>
  );
}
