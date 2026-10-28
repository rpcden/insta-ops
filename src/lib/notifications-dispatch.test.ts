import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fcm.server", () => ({
  isFcmConfigured: vi.fn(() => true),
  sendFcmToDevice: vi.fn(async () => ({ status: "accepted" as const, messageId: "m1" })),
}));

import { isFcmConfigured, sendFcmToDevice } from "@/lib/fcm.server";
import { deliverNotifications } from "@/lib/notifications-dispatch.server";

describe("deliverNotifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isFcmConfigured).mockReturnValue(true);
  });

  it("returns zero counts when there are no recipients", async () => {
    const supabase = {} as never;
    const summary = await deliverNotifications(supabase, {
      recipientUserIds: [],
      title: "T",
      body: "B",
      kind: "admin_broadcast",
    });
    expect(summary.inboxCreated).toBe(0);
    expect(summary.pushAttempted).toBe(0);
    expect(summary.activeDeviceTokens).toBe(0);
  });

  it("creates inbox and attempts FCM when device tokens exist", async () => {
    const userId = "11111111-1111-1111-1111-111111111111";
    const inserts: unknown[] = [];
    const supabase = {
      from(table: string) {
        if (table === "push_device_tokens") {
          return {
            select: () => ({
              in: () => ({
                is: async () => ({
                  data: [{ id: "tok-row", user_id: userId }],
                  error: null,
                }),
              }),
              eq: () => ({
                is: async () => ({
                  data: [{ id: "tok-row", token: "abc1234567890" }],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "user_notifications") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null }),
                }),
              }),
            }),
            insert: (row: unknown) => {
              inserts.push(row);
              return {
                select: () => ({
                  single: async () => ({ data: { id: "notif-1" }, error: null }),
                }),
              };
            },
          };
        }
        if (table === "notification_push_attempts") {
          return { insert: async () => ({ error: null }) };
        }
        if (table === "notification_broadcasts") {
          return {
            update: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    } as never;

    const summary = await deliverNotifications(supabase, {
      recipientUserIds: [userId],
      title: "Hello",
      body: "World",
      kind: "admin_broadcast",
      broadcastId: "b1",
    });

    expect(summary.inboxCreated).toBe(1);
    expect(summary.activeDeviceTokens).toBe(1);
    expect(summary.recipientsWithDeviceTokens).toBe(1);
    expect(summary.pushAttempted).toBe(1);
    expect(summary.pushAccepted).toBe(1);
    expect(sendFcmToDevice).toHaveBeenCalled();
    expect(inserts.length).toBe(1);
  });

  it("reports zero device tokens without attempting FCM", async () => {
    const userId = "22222222-2222-2222-2222-222222222222";
    const supabase = {
      from(table: string) {
        if (table === "push_device_tokens") {
          return {
            select: () => ({
              in: () => ({
                is: async () => ({ data: [], error: null }),
              }),
              eq: () => ({
                is: async () => ({ data: [], error: null }),
              }),
            }),
          };
        }
        if (table === "user_notifications") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null }),
                }),
              }),
            }),
            insert: () => ({
              select: () => ({
                single: async () => ({ data: { id: "n2" }, error: null }),
              }),
            }),
          };
        }
        if (table === "notification_broadcasts") {
          return { update: () => ({ eq: async () => ({ error: null }) }) };
        }
        throw new Error(`unexpected table ${table}`);
      },
    } as never;

    const summary = await deliverNotifications(supabase, {
      recipientUserIds: [userId],
      title: "T",
      body: "B",
      kind: "admin_broadcast",
    });

    expect(summary.inboxCreated).toBe(1);
    expect(summary.activeDeviceTokens).toBe(0);
    expect(summary.pushAttempted).toBe(0);
    expect(sendFcmToDevice).not.toHaveBeenCalled();
  });
});
