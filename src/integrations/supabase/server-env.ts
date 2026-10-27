/**
 * Server-only Supabase config. Safe to read VITE_* fallbacks here — never import this from client code.
 * Hosting (Lovable / Cloudflare) often exposes only VITE_SUPABASE_* to the build; server functions need these resolved.
 */

export type ServerSupabasePublicConfig = {
  url: string;
  publishableKey: string;
};

export type ServerSupabaseConfigError = {
  code: "SUPABASE_SERVER_CONFIG_MISSING";
  message: string;
  missing: string[];
};

function trimUrl(url: string) {
  return url.replace(/\/+$/, "");
}

/** Public (anon/publishable) credentials for user-scoped server clients — not the service role. */
export function resolveServerSupabasePublicConfig():
  | ServerSupabasePublicConfig
  | ServerSupabaseConfigError {
  const urlRaw = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const publishableKey =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
    process.env["VITE_SUPABASE_ANON_KEY"];

  const missing: string[] = [];
  if (!urlRaw?.trim()) {
    missing.push("SUPABASE_URL or VITE_SUPABASE_URL");
  }
  if (!publishableKey?.trim()) {
    missing.push("SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_PUBLISHABLE_KEY");
  }

  if (missing.length > 0) {
    return {
      code: "SUPABASE_SERVER_CONFIG_MISSING",
      missing,
      message:
        `Server Supabase is not configured. Missing: ${missing.join(", ")}. ` +
        "Add these in your hosting dashboard (Lovable Cloud / Cloudflare Workers). " +
        "Server functions do not automatically inherit browser-only VITE_* variables unless the host injects them at runtime.",
    };
  }

  return {
    url: trimUrl(urlRaw!.trim()),
    publishableKey: publishableKey!.trim(),
  };
}

/** Service role client URL (same project URL as public config). */
export function resolveServerSupabaseUrl(): string | ServerSupabaseConfigError {
  const pub = resolveServerSupabasePublicConfig();
  if ("code" in pub) return pub;
  return pub.url;
}

export function resolveServerSupabaseServiceRoleKey(): string | null {
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  return key?.trim() ? key.trim() : null;
}

export function serverSupabaseServiceRoleConfigError(): ServerSupabaseConfigError | null {
  const url = resolveServerSupabaseUrl();
  if (typeof url !== "string") return url;

  const serviceKey = resolveServerSupabaseServiceRoleKey();
  if (serviceKey) return null;

  return {
    code: "SUPABASE_SERVER_CONFIG_MISSING",
    missing: ["SUPABASE_SERVICE_ROLE_KEY"],
    message:
      "Missing SUPABASE_SERVICE_ROLE_KEY for server admin operations. " +
      "Set it only in the hosting dashboard — never in VITE_* or client code.",
  };
}

export function assertServerSupabasePublicConfig(): ServerSupabasePublicConfig {
  const config = resolveServerSupabasePublicConfig();
  if ("code" in config) {
    console.error(`[Supabase] ${config.message}`);
    throw new Error(config.message);
  }
  return config;
}
