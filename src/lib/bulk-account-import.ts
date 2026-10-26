import {
  normalizeInstagramUsername,
  validateNewAccountPassword,
  validateNewAccountUsername,
} from "@/lib/account-create";

export type BulkEmployeeRef = {
  id: string;
  full_name: string;
  email?: string | null;
};

export type BulkAccountDraft = {
  rowNumber: number;
  username: string;
  password: string;
  twoFactor: string;
  /** Raw assignee from paste (email, name, or employee id). Empty = unassigned. */
  employeeRaw: string;
  employeeId: string | null;
};

export type BulkPreviewRow = {
  rowNumber: number;
  username: string;
  passwordStatus: "Provided" | "Missing";
  twoFactorStatus: "Provided" | "Empty";
  assigneeLabel: string;
  valid: boolean;
  errors: string[];
  excluded: boolean;
};

export type BulkImportPreview = {
  rows: BulkPreviewRow[];
  draftsByRow: Map<number, BulkAccountDraft>;
};

export const BULK_ACCOUNT_CSV_TEMPLATE =
  "username,password,two_factor,assigned_employee\n" +
  "example_user,ExamplePassword123,,alice@company.com\n" +
  "demo_user_01,ExamplePassword456,ABCD-EFGH,\n";

const HEADER_RE = /^username\s*[,|\t]/i;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function resolveBulkEmployeeAssignee(
  raw: string,
  employees: BulkEmployeeRef[],
): { employeeId: string | null; label: string; error?: string } {
  const hint = raw.trim();
  if (!hint) {
    return { employeeId: null, label: "Unassigned" };
  }

  if (UUID_RE.test(hint)) {
    const byId = employees.find((e) => e.id === hint);
    if (byId) {
      return { employeeId: byId.id, label: byId.full_name || byId.email || byId.id };
    }
    return { employeeId: null, label: hint, error: "Unknown employee id" };
  }

  const lower = hint.toLowerCase();
  const byEmail = employees.find((e) => e.email?.toLowerCase() === lower);
  if (byEmail) {
    return { employeeId: byEmail.id, label: byEmail.full_name || byEmail.email || byEmail.id };
  }

  const byName = employees.filter((e) => (e.full_name || "").trim().toLowerCase() === lower);
  if (byName.length === 1) {
    const e = byName[0]!;
    return { employeeId: e.id, label: e.full_name || e.email || e.id };
  }
  if (byName.length > 1) {
    return { employeeId: null, label: hint, error: "Ambiguous employee name" };
  }

  return { employeeId: null, label: hint, error: "Unknown employee (use email or full name)" };
}

/** Parse one line into username, password, 2FA, assigned employee (all optional after username). */
export function parseBulkAccountLine(line: string): [string, string, string, string] | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (HEADER_RE.test(trimmed)) return null;

  if (trimmed.includes("\t")) {
    const parts = trimmed.split("\t").map((p) => p.trim());
    return [parts[0] ?? "", parts[1] ?? "", parts[2] ?? "", parts[3] ?? ""];
  }

  const f = parseCsvFields(trimmed, 4);
  return [f[0] ?? "", f[1] ?? "", f[2] ?? "", f[3] ?? ""];
}

/** Minimal RFC-style CSV parser (supports quoted commas). */
export function parseCsvFields(line: string, maxFields: number): string[] {
  const fields: string[] = [];
  let i = 0;

  while (fields.length < maxFields && i <= line.length) {
    if (i >= line.length) {
      fields.push("");
      break;
    }
    if (line[i] === '"') {
      let j = i + 1;
      let value = "";
      while (j < line.length) {
        if (line[j] === '"') {
          if (line[j + 1] === '"') {
            value += '"';
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        value += line[j];
        j += 1;
      }
      fields.push(value.trim());
      if (line[j] === ",") j += 1;
      i = j;
    } else {
      const next = line.indexOf(",", i);
      if (next === -1) {
        fields.push(line.slice(i).trim());
        break;
      }
      fields.push(line.slice(i, next).trim());
      i = next + 1;
    }
  }

  while (fields.length < maxFields) fields.push("");
  return fields;
}

/** @deprecated use parseCsvFields(line, 3) */
export function parseCsvThreeFields(line: string): [string, string, string] {
  const f = parseCsvFields(line, 3);
  return [f[0] ?? "", f[1] ?? "", f[2] ?? ""];
}

export function parseBulkAccountText(text: string): BulkAccountDraft[] {
  const lines = text.split(/\r?\n/);
  const out: BulkAccountDraft[] = [];
  lines.forEach((line, idx) => {
    const parsed = parseBulkAccountLine(line);
    if (!parsed) return;
    const [rawUser, password, twoFactor, employeeRaw] = parsed;
    out.push({
      rowNumber: idx + 1,
      username: normalizeInstagramUsername(rawUser),
      password,
      twoFactor: twoFactor.trim(),
      employeeRaw: employeeRaw.trim(),
      employeeId: null,
    });
  });
  return out;
}

export function buildBulkPreview(
  drafts: BulkAccountDraft[],
  existingUsernames: Set<string>,
  employees: BulkEmployeeRef[],
): BulkImportPreview {
  const seen = new Map<string, number>();
  const rows: BulkPreviewRow[] = [];
  const draftsByRow = new Map<number, BulkAccountDraft>();

  for (const draft of drafts) {
    const errors: string[] = [];
    const username = draft.username;
    const passwordStatus: BulkPreviewRow["passwordStatus"] = draft.password.trim()
      ? "Provided"
      : "Missing";
    const twoFactorStatus: BulkPreviewRow["twoFactorStatus"] = draft.twoFactor ? "Provided" : "Empty";

    const assignee = resolveBulkEmployeeAssignee(draft.employeeRaw, employees);
    if (assignee.error) errors.push(assignee.error);

    const userErr = username ? validateNewAccountUsername(username) : "Username is required";
    if (userErr) errors.push(userErr);

    const passErr = validateNewAccountPassword(draft.password);
    if (passErr) errors.push(passErr);

    const norm = username.toLowerCase();
    if (norm && seen.has(norm)) {
      errors.push(`Duplicate username in batch (first on row ${seen.get(norm)})`);
    } else if (norm) {
      seen.set(norm, draft.rowNumber);
    }

    if (norm && existingUsernames.has(norm)) {
      errors.push("Username already exists");
    }

    const valid = errors.length === 0;
    const readyDraft: BulkAccountDraft = {
      ...draft,
      employeeId: assignee.employeeId,
    };

    rows.push({
      rowNumber: draft.rowNumber,
      username: username || "—",
      passwordStatus,
      twoFactorStatus,
      assigneeLabel: assignee.label,
      valid,
      errors,
      excluded: !valid,
    });
    if (valid) draftsByRow.set(draft.rowNumber, readyDraft);
  }

  return { rows, draftsByRow };
}

export function bulkPreviewCounts(rows: BulkPreviewRow[]) {
  const valid = rows.filter((r) => r.valid);
  const invalid = rows.filter((r) => !r.valid);
  const creatable = rows.filter((r) => r.valid && !r.excluded);
  return {
    total: rows.length,
    valid: valid.length,
    invalid: invalid.length,
    creatable: creatable.length,
  };
}

export function rowsReadyToCreate(rows: BulkPreviewRow[], draftsByRow: Map<number, BulkAccountDraft>) {
  return rows
    .filter((r) => r.valid && !r.excluded)
    .map((r) => ({ preview: r, draft: draftsByRow.get(r.rowNumber)! }))
    .filter((x) => x.draft);
}

export const BULK_CREATE_CONCURRENCY = 3;

export async function runBulkCreateInBatches<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  onProgress?: (done: number, total: number) => void,
) {
  let done = 0;
  for (let i = 0; i < items.length; i += concurrency) {
    const slice = items.slice(i, i + concurrency);
    await Promise.all(
      slice.map(async (item, offset) => {
        await worker(item, i + offset);
        done += 1;
        onProgress?.(done, items.length);
      }),
    );
  }
}

export function mapCreateAccountRpcError(message: string): string {
  if (/create_ig_account_with_credentials|42883/i.test(message)) {
    return "Account create RPC is missing. Apply migration 0015 in Supabase SQL Editor.";
  }
  if (/pgp_sym_encrypt|pgcrypto/i.test(message)) {
    return "Credential encryption misconfigured. Apply migration 0013 in Supabase SQL Editor.";
  }
  if (/Credential encryption key/i.test(message)) {
    return "Credential encryption key is not configured. See SETUP.md.";
  }
  if (/Password is required|Invalid Instagram username/i.test(message)) {
    return message;
  }
  if (/duplicate|unique|already exists/i.test(message)) {
    return "Username already exists";
  }
  if (/Forbidden|Not authenticated/i.test(message)) {
    return "Not authorized to create accounts";
  }
  return "Could not create account";
}
