import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { DatabaseWithNotifications } from "@/lib/notifications-db";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/notifications")({
  head: () => ({ meta: [{ title: "Notifications — InstaOps Manager" }] }),
  component: NotificationsPage,
});

type InboxRow = DatabaseWithNotifications["public"]["Tables"]["user_notifications"]["Row"];

function NotificationsPage() {
  const qc = useQueryClient();
  const inbox = useQuery({
    queryKey: ["my-notifications"],
    queryFn: async () => {
      const client = supabase as unknown as import("@supabase/supabase-js").SupabaseClient<DatabaseWithNotifications>;
      const { data, error } = await client.rpc("list_my_notifications", { _limit: 80 });
      if (error) throw error;
      return (data ?? []) as InboxRow[];
    },
  });

  async function markRead(id: string) {
    const client = supabase as unknown as import("@supabase/supabase-js").SupabaseClient<DatabaseWithNotifications>;
    const { error } = await client.rpc("mark_notification_read", { _notification_id: id });
    if (error) return;
    await qc.invalidateQueries({ queryKey: ["my-notifications"] });
  }

  const rows = inbox.data ?? [];

  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-4">
        <div className="flex items-center gap-2">
          <Bell className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-semibold">Notifications</h1>
        </div>
        <p className="text-xs text-muted-foreground">
          In-app history for your account. Android push requires the native app and Firebase setup.
        </p>
      </header>
      <div className="space-y-2 px-4 pb-24">
        {inbox.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {inbox.error && <p className="text-sm text-destructive">{(inbox.error as Error).message}</p>}
        {!inbox.isLoading && rows.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">No notifications yet.</p>
        )}
        <ul className="space-y-2">
          {rows.map((n) => (
            <li
              key={n.id}
              className={cn(
                "card-surface p-3",
                !n.read_at && "border-primary/40",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{n.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground whitespace-pre-wrap">{n.body}</p>
                  <p className="mt-2 text-[10px] text-muted-foreground">
                    {new Date(n.created_at).toLocaleString()} · {n.kind.replace(/_/g, " ")}
                  </p>
                </div>
                {!n.read_at && (
                  <Button type="button" size="sm" variant="secondary" className="shrink-0 rounded-xl" onClick={() => void markRead(n.id)}>
                    Mark read
                  </Button>
                )}
              </div>
              {n.deep_link && n.deep_link !== "/notifications" && (
                <Link to={n.deep_link as "/"} className="mt-2 inline-block text-xs text-primary">
                  Open related page →
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
