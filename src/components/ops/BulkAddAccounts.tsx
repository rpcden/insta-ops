import { useCallback, useMemo, useState } from "react";
import { Download, Layers, Upload } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  BULK_ACCOUNT_CSV_TEMPLATE,
  BULK_CREATE_CONCURRENCY,
  buildBulkPreview,
  bulkPreviewCounts,
  mapCreateAccountRpcError,
  parseBulkAccountText,
  rowsReadyToCreate,
  runBulkCreateInBatches,
  type BulkPreviewRow,
} from "@/lib/bulk-account-import";
import type { BulkAccountDraft } from "@/lib/bulk-account-import";
import { cn } from "@/lib/utils";

type Step = "input" | "preview" | "creating" | "results";

type CreateResult = {
  rowNumber: number;
  username: string;
  status: "created" | "failed" | "skipped";
  message?: string;
};

export function BulkAddAccounts({
  employees,
}: {
  employees: { id: string; full_name: string; email?: string | null }[];
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("input");
  const [pasteText, setPasteText] = useState("");
  const [previewRows, setPreviewRows] = useState<BulkPreviewRow[]>([]);
  const [draftsByRow, setDraftsByRow] = useState<Map<number, BulkAccountDraft>>(new Map());
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<CreateResult[]>([]);

  const counts = useMemo(() => bulkPreviewCounts(previewRows), [previewRows]);
  const creatable = useMemo(
    () => rowsReadyToCreate(previewRows, draftsByRow),
    [previewRows, draftsByRow],
  );

  const resetAll = useCallback(() => {
    setStep("input");
    setPasteText("");
    setPreviewRows([]);
    setDraftsByRow(new Map());
    setProgress({ done: 0, total: 0 });
    setResults([]);
  }, []);

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) resetAll();
  };

  function downloadTemplate() {
    const blob = new Blob([BULK_ACCOUNT_CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "instaops-bulk-accounts-template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function loadTakenUsernames(usernames: string[]): Promise<Set<string>> {
    if (usernames.length === 0) return new Set();
    const { data, error } = await supabase.rpc("ig_accounts_usernames_taken", {
      _usernames: usernames,
    });
    if (error) {
      if (/ig_accounts_usernames_taken|42883/i.test(error.message)) {
        throw new Error("MISSING_RPC_0016");
      }
      throw new Error(error.message);
    }
    return new Set((data ?? []).map((u: string) => u.toLowerCase()));
  }

  async function goToPreview(fromText: string) {
    const drafts = parseBulkAccountText(fromText);
    if (drafts.length === 0) {
      return toast.error("No account rows found. Check the format and try again.");
    }
    setChecking(true);
    try {
      const taken = await loadTakenUsernames(drafts.map((d) => d.username));
      const built = buildBulkPreview(drafts, taken, employees);
      setPreviewRows(built.rows);
      setDraftsByRow(built.draftsByRow);
      setStep("preview");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Validation failed";
      if (msg === "MISSING_RPC_0016") {
        toast.error(
          "Bulk username check is not in the database. Apply drizzle/migrations/0016_bulk_usernames_taken_check.sql, then retry.",
        );
      } else {
        toast.error("Could not validate usernames against the server.");
      }
    } finally {
      setChecking(false);
    }
  }

  async function onPickFile(file: File | null) {
    if (!file) return;
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      return toast.error("Please choose a .csv file");
    }
    const text = await file.text();
    setPasteText(text);
    await goToPreview(text);
  }

  function toggleExcluded(rowNumber: number) {
    setPreviewRows((rows) =>
      rows.map((r) => (r.rowNumber === rowNumber ? { ...r, excluded: !r.excluded } : r)),
    );
  }

  async function createAccounts() {
    const toCreate = rowsReadyToCreate(previewRows, draftsByRow);
    if (toCreate.length === 0) return toast.error("No valid rows to create");

    setStep("creating");
    setProgress({ done: 0, total: toCreate.length });
    const outcome: CreateResult[] = [];

    await runBulkCreateInBatches(
      toCreate,
      BULK_CREATE_CONCURRENCY,
      async (row) => {
        const draft = row.draft;
        const args: {
          _username: string;
          _password: string;
          _two_factor?: string;
          _employee_id?: string;
        } = {
          _username: draft.username,
          _password: draft.password,
        };
        if (draft.twoFactor) args._two_factor = draft.twoFactor;
        if (draft.employeeId) args._employee_id = draft.employeeId;

        const { error } = await supabase.rpc("create_ig_account_with_credentials", args);
        if (error) {
          outcome.push({
            rowNumber: draft.rowNumber,
            username: draft.username,
            status: "failed",
            message: mapCreateAccountRpcError(error.message),
          });
        } else {
          outcome.push({
            rowNumber: draft.rowNumber,
            username: draft.username,
            status: "created",
          });
        }
      },
      (done, total) => setProgress({ done, total }),
    );

    previewRows
      .filter((r) => r.excluded && r.valid)
      .forEach((r) => {
        outcome.push({
          rowNumber: r.rowNumber,
          username: r.username,
          status: "skipped",
          message: "Excluded before create",
        });
      });

    previewRows
      .filter((r) => !r.valid)
      .forEach((r) => {
        outcome.push({
          rowNumber: r.rowNumber,
          username: r.username,
          status: "skipped",
          message: r.errors.join("; "),
        });
      });

    outcome.sort((a, b) => a.rowNumber - b.rowNumber);
    setResults(outcome);
    setStep("results");
    setPasteText("");
    setPreviewRows([]);
    setDraftsByRow(new Map());
    qc.invalidateQueries({ queryKey: ["accounts"] });
  }

  const created = results.filter((r) => r.status === "created").length;
  const failed = results.filter((r) => r.status === "failed").length;
  const skipped = results.filter((r) => r.status === "skipped").length;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button variant="secondary" className="h-11 rounded-full px-3 text-xs font-semibold" aria-label="Bulk add accounts">
          <Layers className="mr-1 h-4 w-4" />
          Bulk
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[min(90vh,720px)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk Add Instagram Accounts</DialogTitle>
        </DialogHeader>

        {step === "input" && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              One account per line:{" "}
              <span className="font-mono">username,password,2FA,assigned employee</span> or tab-separated from
              Excel/Sheets. 2FA and employee are optional. Use employee email or full name in the last column.
              Passwords are not shown in preview.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={downloadTemplate}>
                <Download className="h-4 w-4" /> Download CSV template
              </Button>
              <Label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium">
                <Upload className="h-4 w-4" />
                Upload CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
                />
              </Label>
            </div>
            <div className="space-y-1">
              <Label htmlFor="bulk-paste">Paste accounts</Label>
              <Textarea
                id="bulk-paste"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                className="min-h-[160px] rounded-xl font-mono text-xs"
                placeholder={"demo_user_01,ExamplePassword123,ABCD-EFGH,jane@company.com\nuser2,Pass456,,"}
                autoComplete="off"
              />
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="h-11 flex-1 rounded-xl" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                className="h-11 flex-[2] rounded-xl"
                disabled={checking || !pasteText.trim()}
                onClick={() => goToPreview(pasteText)}
              >
                {checking ? "Validating…" : "Preview"}
              </Button>
            </div>
          </div>
        )}

        {step === "preview" && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Valid: <span className="font-semibold text-foreground">{counts.valid}</span> · Invalid:{" "}
              <span className="font-semibold text-foreground">{counts.invalid}</span> · Ready to create:{" "}
              <span className="font-semibold text-primary">{counts.creatable}</span>
            </p>
            <div className="max-h-52 overflow-auto rounded-xl border">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-muted/80 text-muted-foreground">
                  <tr>
                    <th className="p-2">#</th>
                    <th className="p-2">Username</th>
                    <th className="p-2">Password</th>
                    <th className="p-2">2FA</th>
                    <th className="p-2">Employee</th>
                    <th className="p-2">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((r) => (
                    <tr key={r.rowNumber} className={cn("border-t", r.excluded && "opacity-50")}>
                      <td className="p-2">{r.rowNumber}</td>
                      <td className="p-2 font-medium">{r.username}</td>
                      <td className="p-2">{r.passwordStatus}</td>
                      <td className="p-2">{r.twoFactorStatus}</td>
                      <td className="max-w-[88px] truncate p-2" title={r.assigneeLabel}>
                        {r.assigneeLabel}
                      </td>
                      <td className="p-2">
                        {r.valid ? (
                          <button
                            type="button"
                            className="text-primary underline"
                            onClick={() => toggleExcluded(r.rowNumber)}
                          >
                            {r.excluded ? "Include" : "Exclude"}
                          </button>
                        ) : (
                          <span className="text-destructive">{r.errors.join("; ")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="h-11 flex-1 rounded-xl" onClick={() => setStep("input")}>
                Back
              </Button>
              <Button
                type="button"
                className="h-11 flex-[2] rounded-xl"
                disabled={creatable.length === 0}
                onClick={createAccounts}
              >
                Create {counts.creatable} account{counts.creatable === 1 ? "" : "s"}
              </Button>
            </div>
          </div>
        )}

        {step === "creating" && (
          <div className="space-y-3 py-6 text-center">
            <p className="text-sm font-medium">Creating accounts…</p>
            <p className="text-xs text-muted-foreground">
              {progress.done} / {progress.total}
            </p>
            <div className="mx-auto h-2 max-w-xs overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: progress.total ? `${(100 * progress.done) / progress.total}%` : "0%" }}
              />
            </div>
          </div>
        )}

        {step === "results" && (
          <div className="space-y-3">
            <p className="text-sm">
              Created <span className="font-semibold text-primary">{created}</span> · Failed{" "}
              <span className="font-semibold text-destructive">{failed}</span> · Skipped{" "}
              <span className="font-semibold">{skipped}</span>
            </p>
            <div className="max-h-52 overflow-auto rounded-xl border text-[11px]">
              <ul className="divide-y">
                {results.map((r) => (
                  <li key={`${r.rowNumber}-${r.username}`} className="flex gap-2 px-2 py-1.5">
                    <span className="text-muted-foreground">#{r.rowNumber}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">@{r.username}</span>
                    <span
                      className={cn(
                        r.status === "created" && "text-primary",
                        r.status === "failed" && "text-destructive",
                        r.status === "skipped" && "text-muted-foreground",
                      )}
                    >
                      {r.status}
                    </span>
                    {r.message ? <span className="text-muted-foreground truncate">{r.message}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
            <Button type="button" className="h-11 w-full rounded-xl" onClick={() => close(false)}>
              Done
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
