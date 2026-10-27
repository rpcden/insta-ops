import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

describe("Auth routing", () => {
  const router = () => createRouter({ routeTree, context: { queryClient: new QueryClient() } });

  it("matches sign-in at /auth", () => {
    const matches = router().matchRoutes("/auth");
    expect(matches.at(-1)?.routeId).toBe("/auth/");
  });

  it("matches signup at /auth/signup (not sign-in index)", () => {
    const matches = router().matchRoutes("/auth/signup");
    const leaf = matches.at(-1);
    expect(leaf?.routeId).not.toBe(rootRouteId);
    expect(leaf?.routeId).toBe("/auth/signup");
    expect(leaf?.routeId).not.toBe("/auth/");
  });
});
