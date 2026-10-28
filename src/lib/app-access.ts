import { supabase } from "@/integrations/supabase/client";
import { hasAppAccess } from "@/lib/signup-access";
import { normalizeAppRole } from "@/lib/roles";

/** Where to send the user after sign-in or email confirmation. */
export async function resolvePostAuthPath(): Promise<"/home" | "/onboarding/pending" | "/auth"> {
  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData.session?.user;
  if (!user) return "/auth";
  const { data: roles, error } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  if (error) throw error;
  const normalized = (roles ?? []).map((x) => normalizeAppRole(x.role));
  return hasAppAccess(normalized) ? "/home" : "/onboarding/pending";
}
