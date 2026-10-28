import { describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useActionLock } from "./use-action-lock";

describe("useActionLock", () => {
  it("runs the handler once when clicked twice in quick succession", async () => {
    const fn = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return "ok";
    });
    const { result } = renderHook(() => useActionLock());

    await act(async () => {
      const p1 = result.current.run(fn);
      const p2 = result.current.run(fn);
      expect(await p1).toBe("ok");
      expect(await p2).toBeUndefined();
    });

    expect(fn).toHaveBeenCalledTimes(1);
  });

});
