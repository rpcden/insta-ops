import { supabase } from "@/integrations/supabase/client";
import { hasAppAccess } from "@/lib/signup-access";
import { normalizeAppRole } from "@/lib/roles";

/** Where to send the user after sign-in or email confirmation. */
export async function resolvePostAuthPath(): Promise<"/home" | "/onboarding/pending" | "/auth"> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return "/auth";
  const { data: roles, error } = await supabase.from("user_roles").select("role").eq("user_id", u.user.id);
  if (error) throw error;
  const normalized = (roles ?? []).map((x) => normalizeAppRole(x.role));
  return hasAppAccess(normalized) ? "/home" : "/onboarding/pending";
}
