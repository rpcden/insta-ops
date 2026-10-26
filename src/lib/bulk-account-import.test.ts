import { describe, expect, it } from "vitest";

import {
  BULK_ACCOUNT_CSV_TEMPLATE,
  buildBulkPreview,
  mapCreateAccountRpcError,
  parseBulkAccountLine,
  parseBulkAccountText,
  parseCsvFields,
  parseCsvThreeFields,
  resolveBulkEmployeeAssignee,
  rowsReadyToCreate,
  runBulkCreateInBatches,
} from "@/lib/bulk-account-import";

const employees = [
  { id: "11111111-1111-4111-8111-111111111111", full_name: "Jane Doe", email: "jane@company.com" },
  { id: "22222222-2222-4222-8222-222222222222", full_name: "John Smith", email: "john@company.com" },
];

describe("bulk account import parsing", () => {
  it("parses comma-separated lines with optional employee", () => {
    expect(parseBulkAccountLine("demo_user_01,ExamplePassword123,ABCD-EFGH,jane@company.com")).toEqual([
      "demo_user_01",
      "ExamplePassword123",
      "ABCD-EFGH",
      "jane@company.com",
    ]);
  });

  it("parses tab-separated lines", () => {
    expect(parseBulkAccountLine("user1\tpass1\tcode1\tJane Doe")).toEqual([
      "user1",
      "pass1",
      "code1",
      "Jane Doe",
    ]);
  });

  it("supports blank optional 2FA and employee", () => {
    expect(parseBulkAccountLine("user1,pass1,,")).toEqual(["user1", "pass1", "", ""]);
  });

  it("handles quoted commas in CSV fields", () => {
    expect(parseCsvThreeFields('"user,name",pass,"a,b,c"')).toEqual(["user,name", "pass", "a,b,c"]);
    expect(parseCsvFields('"user,name",pass,"a,b,c",jane@company.com', 4)[3]).toBe("jane@company.com");
  });

  it("skips header and empty lines", () => {
    const text = "username,password,two_factor,assigned_employee\n\nuser1,pass1,,\n# comment\nuser2,pass2,code,";
    const drafts = parseBulkAccountText(text);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]?.username).toBe("user1");
    expect(drafts[1]?.username).toBe("user2");
  });

  it("template is valid parse input", () => {
    const drafts = parseBulkAccountText(BULK_ACCOUNT_CSV_TEMPLATE);
    expect(drafts.length).toBeGreaterThanOrEqual(2);
  });
});

describe("bulk employee assignee resolution", () => {
  it("matches email or full name", () => {
    expect(resolveBulkEmployeeAssignee("jane@company.com", employees).employeeId).toBe(employees[0]!.id);
    expect(resolveBulkEmployeeAssignee("Jane Doe", employees).employeeId).toBe(employees[0]!.id);
    expect(resolveBulkEmployeeAssignee("", employees).label).toBe("Unassigned");
  });

  it("rejects unknown employee", () => {
    expect(resolveBulkEmployeeAssignee("nobody@company.com", employees).error).toMatch(/Unknown/);
  });
});

describe("bulk account validation", () => {
  it("flags missing password and duplicate usernames in batch", () => {
    const drafts = parseBulkAccountText("a,pass1,,\na,pass2,,\nb,,c,");
    const { rows } = buildBulkPreview(drafts, new Set(), employees);
    expect(rows[0]?.valid).toBe(true);
    expect(rows[1]?.valid).toBe(false);
    expect(rows[1]?.errors.some((e) => /Duplicate/i.test(e))).toBe(true);
    expect(rows[2]?.valid).toBe(false);
    expect(rows[2]?.errors.some((e) => /Password/i.test(e))).toBe(true);
  });

  it("flags existing usernames from server set", () => {
    const drafts = parseBulkAccountText("existing,pass1,,\nnewuser,pass2,,");
    const { rows, draftsByRow } = buildBulkPreview(drafts, new Set(["existing"]), employees);
    expect(rows[0]?.valid).toBe(false);
    expect(rows[0]?.errors).toContain("Username already exists");
    expect(rows[1]?.valid).toBe(true);
    expect(rowsReadyToCreate(rows, draftsByRow)).toHaveLength(1);
  });

  it("binds per-row employee on valid drafts", () => {
    const drafts = parseBulkAccountText("user1,pass1,,jane@company.com");
    const { draftsByRow } = buildBulkPreview(drafts, new Set(), employees);
    expect(draftsByRow.get(1)?.employeeId).toBe(employees[0]!.id);
  });

  it("maps RPC errors without echoing secrets", () => {
    expect(mapCreateAccountRpcError("function pgp_sym_encrypt(text, text) does not exist")).toMatch(/0013/);
    expect(mapCreateAccountRpcError("Invalid Instagram username")).toBe("Invalid Instagram username");
    expect(mapCreateAccountRpcError("secret password leak")).toBe("Could not create account");
  });
});

describe("bulk create batch runner", () => {
  it("runs workers with bounded concurrency", async () => {
    const order: number[] = [];
    await runBulkCreateInBatches([1, 2, 3, 4, 5], 2, async (n) => {
      order.push(n);
    });
    expect(order).toHaveLength(5);
  });
});

describe("bulk preview privacy", () => {
  it("never puts passwords in preview rows", () => {
    const drafts = parseBulkAccountText("user,SecretPass,,");
    const { rows } = buildBulkPreview(drafts, new Set(), employees);
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain("SecretPass");
    expect(rows[0]?.passwordStatus).toBe("Provided");
  });
});
