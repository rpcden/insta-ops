import { afterEach, describe, expect, it } from "vitest";
import {
  resolveServerSupabasePublicConfig,
  serverSupabaseServiceRoleConfigError,
} from "@/integrations/supabase/server-env";

describe("server Supabase env resolution", () => {
  const env = process.env;

  afterEach(() => {
    process.env = { ...env };
  });

  it("uses SUPABASE_* when set", () => {
    process.env = {
      ...env,
      SUPABASE_URL: "https://abc.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "pk_test",
    };
    delete process.env["VITE_SUPABASE_URL"];
    delete process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

    const config = resolveServerSupabasePublicConfig();
    expect("url" in config && config.url).toBe("https://abc.supabase.co");
    expect("publishableKey" in config && config.publishableKey).toBe("pk_test");
  });

  it("falls back to VITE_* for server functions when SUPABASE_* are unset", () => {
    process.env = {
      ...env,
      VITE_SUPABASE_URL: "https://vite.supabase.co/",
      VITE_SUPABASE_PUBLISHABLE_KEY: "pk_vite",
    };
    delete process.env["SUPABASE_URL"];
    delete process.env["SUPABASE_PUBLISHABLE_KEY"];

    const config = resolveServerSupabasePublicConfig();
    expect("url" in config && config.url).toBe("https://vite.supabase.co");
    expect("publishableKey" in config && config.publishableKey).toBe("pk_vite");
  });

  it("returns a clear error when public server config is missing", () => {
    process.env = { ...env };
    delete process.env["SUPABASE_URL"];
    delete process.env["VITE_SUPABASE_URL"];
    delete process.env["SUPABASE_PUBLISHABLE_KEY"];
    delete process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

    const config = resolveServerSupabasePublicConfig();
    expect("code" in config && config.code).toBe("SUPABASE_SERVER_CONFIG_MISSING");
    expect("message" in config && config.message).toMatch(/hosting dashboard/i);
  });

  it("never treats VITE_* as service role key", () => {
    process.env = {
      ...env,
      VITE_SUPABASE_URL: "https://vite.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "pk_vite",
    };
    delete process.env["SUPABASE_SERVICE_ROLE_KEY"];

    const err = serverSupabaseServiceRoleConfigError();
    expect(err?.missing).toEqual(["SUPABASE_SERVICE_ROLE_KEY"]);
  });
});
