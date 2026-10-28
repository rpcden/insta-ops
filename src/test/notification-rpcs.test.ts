import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = join(process.cwd(), "drizzle", "migrations");

describe("notification RPC migrations", () => {
  const sql0025 = readFileSync(join(migrationsDir, "0025_notifications.sql"), "utf8");
  const sql0026 = readFileSync(join(migrationsDir, "0026_notification_inbox_list_rpcs.sql"), "utf8");
  const dbTypes = readFileSync(join(process.cwd(), "src", "lib", "notifications-db.ts"), "utf8");
  const server = readFileSync(join(process.cwd(), "src", "lib", "notifications.server.ts"), "utf8");
  const alertsPage = readFileSync(
    join(process.cwd(), "src", "routes", "_authenticated", "notifications.tsx"),
    "utf8",
  );
  const adminPanel = readFileSync(
    join(process.cwd(), "src", "components", "ops", "AdminNotificationsPanel.tsx"),
    "utf8",
  );

  it("defines list_my_notifications with _limit int", () => {
    expect(sql0025).toMatch(/CREATE OR REPLACE FUNCTION public\.list_my_notifications\(_limit int/);
    expect(sql0026).toMatch(/CREATE OR REPLACE FUNCTION public\.list_my_notifications\(_limit int/);
  });

  it("defines list_notification_broadcasts_admin with _limit int", () => {
    expect(sql0025).toMatch(
      /CREATE OR REPLACE FUNCTION public\.list_notification_broadcasts_admin\(_limit int/,
    );
    expect(sql0026).toMatch(
      /CREATE OR REPLACE FUNCTION public\.list_notification_broadcasts_admin\(_limit int/,
    );
  });

  it("defines create_admin_notification_broadcast with title, body, audience, user_ids", () => {
    const sig =
      /CREATE OR REPLACE FUNCTION public\.create_admin_notification_broadcast\(\s*_title text,\s*_body text,\s*_audience public\.notification_audience,\s*_user_ids uuid\[\]/s;
    expect(sql0025).toMatch(sig);
    expect(sql0026).toMatch(sig);
  });

  it("returns broadcast_id and recipient_ids for send flow", () => {
    for (const sql of [sql0025, sql0026]) {
      expect(sql).toContain("broadcast_id uuid");
      expect(sql).toContain("recipient_ids uuid[]");
    }
    expect(server).toContain('rpc("create_admin_notification_broadcast", broadcastArgs)');
    expect(server).toContain("broadcast_id");
    expect(server).toContain("recipient_ids");
  });

  it("scopes inbox to auth.uid() and admin lists/history to has_role admin", () => {
    for (const sql of [sql0025, sql0026]) {
      expect(sql).toContain("WHERE n.user_id = auth.uid()");
      expect(sql).toContain("WHERE public.has_role(auth.uid(), 'admin')");
      expect(sql).toMatch(/IF NOT public\.has_role\(uid, 'admin'\)/);
    }
  });

  it("grants EXECUTE to authenticated only for the three list/create RPCs", () => {
    for (const sql of [sql0025, sql0026]) {
      expect(sql).toContain(
        "GRANT EXECUTE ON FUNCTION public.create_admin_notification_broadcast(text, text, public.notification_audience, uuid[]) TO authenticated",
      );
      expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.list_my_notifications(int) TO authenticated");
      expect(sql).toContain(
        "GRANT EXECUTE ON FUNCTION public.list_notification_broadcasts_admin(int) TO authenticated",
      );
    }
  });

  it("matches frontend and server RPC argument names", () => {
    expect(dbTypes).toContain("_title: string");
    expect(dbTypes).toContain("_body: string");
    expect(dbTypes).toContain("_audience: NotificationAudience");
    expect(dbTypes).toContain("_user_ids?: string[] | null");
    expect(dbTypes).toContain("_limit?: number");
    expect(alertsPage).toContain('rpc("list_my_notifications", { _limit: 80 })');
    expect(adminPanel).toContain('"list_notification_broadcasts_admin"');
    expect(server).toContain("_title:");
    expect(server).toContain("_audience:");
  });

  it("0026 reloads PostgREST schema cache", () => {
    expect(sql0026).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
