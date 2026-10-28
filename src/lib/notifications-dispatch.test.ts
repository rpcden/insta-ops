import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fcm.server", () => ({
  sendFcmToDevice: vi.fn(async () => ({ status: "skipped" as const })),
}));

import { deliverNotifications } from "@/lib/notifications-dispatch.server";

describe("deliverNotifications", () => {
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
  });
});
