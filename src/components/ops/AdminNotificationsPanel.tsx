import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { DatabaseWithNotifications, NotificationAudience } from "@/lib/notifications-db";
import { sendAdminNotificationFn, type SendBroadcastInput } from "@/lib/notifications.server";
import { usePeople } from "@/lib/ops";
import { useActionLock } from "@/lib/use-action-lock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

type BroadcastRow = DatabaseWithNotifications["public"]["Tables"]["notification_broadcasts"]["Row"];

const AUDIENCE_LABEL: Record<NotificationAudience, string> = {
  all_active: "All active users",
  admins: "Admins",
  managers: "Managers",
  individual: "Selected users",
};

export function AdminNotificationsPanel() {
  const people = usePeople();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<NotificationAudience>("all_active");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { busy, run } = useActionLock();

  const history = useQuery({
    queryKey: ["notification-broadcasts"],
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as import("@supabase/supabase-js").SupabaseClient<DatabaseWithNotifications>).rpc(
        "list_notification_broadcasts_admin",
        { _limit: 25 },
      );
      if (error) throw error;
      return (data ?? []) as BroadcastRow[];
    },
  });

  const profiles = people.data?.profiles ?? [];

  const previewRecipients = useMemo(() => {
    if (audience === "individual") {
      return selectedUsers
        .map((id) => profiles.find((p) => p.id === id))
        .filter(Boolean)
        .map((p) => p!.full_name || p!.email || p!.id);
    }
    return [AUDIENCE_LABEL[audience]];
  }, [audience, selectedUsers, profiles]);

  function toggleUser(id: string) {
    setSelectedUsers((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function send() {
    await run(async () => {
      try {
        const payload: SendBroadcastInput = {
          title: title.trim(),
          body: body.trim(),
          audience,
        };
        if (audience === "individual") payload.userIds = selectedUsers;
        const result = await sendAdminNotificationFn({ data: payload });
        const pushLine =
          result.pushAttempted > 0
            ? `FCM accepted ${result.pushAccepted}/${result.pushAttempted}`
            : result.activeDeviceTokens > 0 && !result.fcmConfigured
              ? "FCM skipped (server Firebase not configured)"
              : "FCM 0/0 (no registered Android devices — recipient must open the native app, allow notifications, and stay signed in)";
        toast.success(`Sent to ${result.recipientCount} users · inbox ${result.inboxCreated} · ${pushLine}`);
        setTitle("");
        setBody("");
        setSelectedUsers([]);
        setConfirmOpen(false);
        await qc.invalidateQueries({ queryKey: ["notification-broadcasts"] });
      } catch (err) {
        toast.error((err as Error).message);
      }
    });
  }

  return (
    <section className="card-surface space-y-4 p-4">
      <h2 className="text-sm font-semibold text-muted-foreground">Notifications</h2>
      <p className="text-[11px] text-muted-foreground">
        Broadcast in-app messages and Android push (when users have registered devices). FCM acceptance is not guaranteed delivery.
      </p>

      <div className="space-y-2">
        <Label htmlFor="notif-title">Title</Label>
        <Input
          id="notif-title"
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="h-11 rounded-xl"
          placeholder="Short title"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="notif-body">Message</Label>
        <Textarea
          id="notif-body"
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="min-h-[100px] rounded-xl"
          placeholder="Notification body (no account credentials or secrets)"
        />
      </div>
      <div className="space-y-2">
        <Label>Recipients</Label>
        <Select value={audience} onValueChange={(v) => setAudience(v as NotificationAudience)}>
          <SelectTrigger className="h-11 rounded-xl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(AUDIENCE_LABEL) as NotificationAudience[]).map((k) => (
              <SelectItem key={k} value={k}>
                {AUDIENCE_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {audience === "individual" && (
        <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border p-2">
          {profiles.map((p) => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedUsers.includes(p.id)}
                  onChange={() => toggleUser(p.id)}
                />
                <span className="truncate">{p.full_name || p.email || p.id}</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-xl bg-muted/60 p-3 text-xs">
        <p className="font-semibold text-muted-foreground">Preview</p>
        <p className="mt-1 font-medium">{title.trim() || "—"}</p>
        <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{body.trim() || "—"}</p>
        <p className="mt-2 text-[11px]">To: {previewRecipients.join(", ") || "—"}</p>
      </div>

      <Button
        type="button"
        className="h-11 w-full rounded-xl"
        disabled={busy || !title.trim() || !body.trim()}
        onClick={() => setConfirmOpen(true)}
      >
        Review & send
      </Button>

      <div className="space-y-2 border-t pt-3">
        <h3 className="text-xs font-semibold text-muted-foreground">History</h3>
        {history.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {history.error && <p className="text-sm text-destructive">{(history.error as Error).message}</p>}
        {(history.data ?? []).length === 0 && !history.isLoading && (
          <p className="text-sm text-muted-foreground">No broadcasts yet.</p>
        )}
        <ul className="space-y-2">
          {(history.data ?? []).map((b) => (
            <li key={b.id} className="rounded-xl border p-2 text-xs">
              <p className="font-semibold">{b.title}</p>
              <p className="text-muted-foreground">{new Date(b.created_at).toLocaleString()}</p>
              <p>
                {b.recipient_count} recipients · inbox {b.inbox_created_count} · FCM accepted {b.push_accepted_count}/
                {b.push_attempted_count}
                {b.push_error_count > 0 && (
                  <span className="text-destructive"> · {b.push_error_count} errors</span>
                )}
              </p>
              {b.last_error && <p className="text-destructive truncate">Last error: {b.last_error}</p>}
            </li>
          ))}
        </ul>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Send notification?</AlertDialogTitle>
            <AlertDialogDescription>
              This will create inbox entries and attempt Android push for registered devices. You cannot undo a broadcast.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction className={cn("rounded-xl")} disabled={busy} onClick={() => void send()}>
              {busy ? "Sending…" : "Send now"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
