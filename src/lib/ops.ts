import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type Role = Database["public"]["Enums"]["app_role"];
export type AccountStatus = Database["public"]["Enums"]["account_status"];
export type AdsStatus = Database["public"]["Enums"]["ads_status"];
export type FundingStatus = Database["public"]["Enums"]["funding_status"];
export type RequestStatus = Database["public"]["Enums"]["request_status"];
export type Account = Database["public"]["Tables"]["ig_accounts"]["Row"];
export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Team = Database["public"]["Tables"]["teams"]["Row"];
export type FundingRequest = Database["public"]["Tables"]["funding_requests"]["Row"];
export type ActivityLog = Database["public"]["Tables"]["activity_logs"]["Row"];

export type Tone = "good" | "warn" | "bad" | "info" | "neutral";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  team_leader: "Team Leader",
  account_manager: "Account Manager",
  ads_manager: "Ads Manager",
  funding_manager: "Funding Manager",
  employee: "Employee",
};
export const ROLES = Object.keys(ROLE_LABEL) as Role[];

export const ACCOUNT_STATUS: Record<AccountStatus, [string, Tone]> = {
  perfect: ["Perfect", "good"],
  working: ["Working", "info"],
  disabled: ["Disabled", "bad"],
  checkpoint: ["Checkpoint", "warn"],
  message_restriction: ["Msg Restriction", "warn"],
  suspended: ["Suspended", "bad"],
  verification_required: ["Verify Required", "warn"],
  error: ["Error", "bad"],
};
export const ADS_STATUS: Record<AdsStatus, [string, Tone]> = {
  active: ["Ads Active", "good"],
  not_running: ["Not Running", "neutral"],
  ad_error: ["Ad Error", "bad"],
  restricted: ["Restricted", "bad"],
  review: ["In Review", "warn"],
};
export const FUNDING_STATUS: Record<FundingStatus, [string, Tone]> = {
  funded: ["Funded", "good"],
  need_funds: ["Need Funds", "warn"],
  pending: ["Pending", "info"],
  funding_error: ["Funding Error", "bad"],
};
export const REQUEST_STATUS: Record<RequestStatus, [string, Tone]> = {
  pending: ["Pending", "warn"],
  approved: ["Approved", "info"],
  rejected: ["Rejected", "bad"],
  completed: ["Funded", "good"],
};

export function statusLabel(field: string, v: string | null) {
  if (!v) return "—";
  const map: Record<string, Record<string, [string, Tone]>> = {
    account_status: ACCOUNT_STATUS,
    ads_status: ADS_STATUS,
    funding_status: FUNDING_STATUS,
    funding_request: REQUEST_STATUS,
  };
  return map[field]?.[v]?.[0] ?? v;
}

export const FIELD_LABEL: Record<string, string> = {
  account_status: "Account",
  ads_status: "Ads",
  funding_status: "Funding",
  funding_request: "Fund request",
  employee: "Assignee",
};

export function timeAgo(iso: string | null) {
  if (!iso) return "";
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Not signed in");
      const [{ data: profile }, { data: roles }] = await Promise.all([
        supabase.from("profiles").select("id, full_name, team_id, created_at").eq("id", u.user.id).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", u.user.id),
      ]);
      const r = (roles ?? []).map((x) => x.role);
      return {
        id: u.user.id,
        email: u.user.email ?? "",
        profile,
        roles: r,
        has: (role: Role) => r.includes(role),
        isAdmin: r.includes("admin"),
      };
    },
    staleTime: 60_000,
  });
}

export function usePeople() {
  return useQuery({
    queryKey: ["people"],
    queryFn: async () => {
      const [p, r, t, e] = await Promise.all([
        supabase.from("profiles").select("id, full_name, team_id, created_at").order("full_name"),
        supabase.from("user_roles").select("user_id, role"),
        supabase.from("teams").select("*").order("name"),
        supabase.rpc("profile_emails"),
      ]);
      const emails = new Map((e.data ?? []).map((x) => [x.id, x.email]));
      const profiles: Profile[] = (p.data ?? []).map((x) => ({ ...x, email: emails.get(x.id) ?? null }));
      const roles = r.data ?? [];
      const teams = t.data ?? [];
      const byId = new Map(profiles.map((x) => [x.id, x]));
      return {
        profiles,
        teams,
        rolesOf: (id: string) => roles.filter((x) => x.user_id === id).map((x) => x.role),
        name: (id: string | null) => (id ? byId.get(id)?.full_name || byId.get(id)?.email || "Unknown" : "Unassigned"),
        teamName: (id: string | null) => teams.find((x) => x.id === id)?.name ?? "No team",
      };
    },
    staleTime: 30_000,
  });
}

export function useAccounts() {
  return useQuery({
    queryKey: ["accounts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("ig_accounts").select("*").order("internal_id");
      if (error) throw error;
      return data;
    },
  });
}

export function useFunding() {
  return useQuery({
    queryKey: ["funding"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("funding_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      return data;
    },
  });
}

export function useLogs() {
  return useQuery({
    queryKey: ["logs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("activity_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return data;
    },
  });
}

/** Live updates: refresh cached data when any tracked table changes. */
export function useLiveSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const ch = supabase
      .channel("ops-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "ig_accounts" }, () => {
        qc.invalidateQueries({ queryKey: ["accounts"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "funding_requests" }, () => {
        qc.invalidateQueries({ queryKey: ["funding"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "activity_logs" }, () => {
        qc.invalidateQueries({ queryKey: ["logs"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [qc]);
}

export function downloadCsv(filename: string, rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
