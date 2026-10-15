import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "InstaOps Manager — Instagram account operations" },
      { name: "description", content: "Track Instagram accounts, ads, funding requests and team activity from your phone." },
      { property: "og:title", content: "InstaOps Manager" },
      { property: "og:description", content: "Track Instagram accounts, ads, funding and team activity from your phone." },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      navigate({ to: data.session ? "/home" : "/auth", replace: true });
    });
  }, [navigate]);
  return (
    <div className="hero-glow flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <img src="/icon-192.png" alt="" width={72} height={72} className="rounded-2xl" />
      <h1 className="text-2xl font-semibold">InstaOps Manager</h1>
      <Link to="/auth" className="text-sm text-primary">Sign in</Link>
    </div>
  );
}
