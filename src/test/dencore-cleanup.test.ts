import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRouter } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { ROLES } from "@/lib/ops";
import { routeTree } from "@/routeTree.gen";

const FORBIDDEN_IN_APP = [
  /useFunding\b/,
  /FUNDING_STATUS/,
  /REQUEST_STATUS/,
  /funding_manager/,
  /account_manager/,
  /ads_manager/,
  /team_leader/,
  /Team Leader/,
  /teamName/,
  /\/funding/,
  /FundingPage/,
  /RequestFunds/,
  /RequestCard/,
];

const SKIP_PATHS = [
  "integrations/supabase/types.ts",
  "test/dencore-cleanup.test.ts",
  "lib/instops-permissions.test.ts",
  "lib/roles.ts",
  "lib/roles.test.ts",
];

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules") continue;
      walk(p, acc);
    } else if (/\.(tsx?)$/.test(name)) acc.push(p);
  }
  return acc;
}

describe("InstaOps cleanup — no funding or team product surface", () => {
  it("route tree has no /funding route", () => {
    const router = createRouter({ routeTree, context: { queryClient: undefined as never } });
    const matches = router.matchRoutes("/funding");
    const last = matches.at(-1);
    expect(last?.fullPath).not.toBe("/funding");
  });

  it("only three application roles are defined", () => {
    expect(ROLES).toEqual(["admin", "manager", "employee"]);
  });

  it("app source has no funding or team workflow references (except DB types)", () => {
    const root = join(process.cwd(), "src");
    const files = walk(root);
    const hits: string[] = [];
    for (const file of files) {
      const rel = file.replace(/\\/g, "/").slice(root.replace(/\\/g, "/").length + 1);
      if (SKIP_PATHS.some((s) => rel.includes(s))) continue;
      const text = readFileSync(file, "utf8");
      for (const re of FORBIDDEN_IN_APP) {
        if (re.test(text)) hits.push(`${rel}: ${re.source}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
