import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

let bootstrapDone = false;
let bootstrapPromise: Promise<Session | null> | null = null;

function authUserPrefix(userId: string | undefined): string | null {
  if (!userId) return null;
  return userId.slice(0, 8);
}

function authLog(stage: string, detail?: Record<string, string | boolean | null>) {
  if (detail) console.info(`[auth] ${stage}`, detail);
  else console.info(`[auth] ${stage}`);
}

/**
 * Resolves once Supabase has emitted INITIAL_SESSION (storage/session restoration finished).
 * Safe to call from route guards and hooks; subsequent calls use getSession().
 */
export function ensureAuthBootstrapped(): Promise<Session | null> {
  if (bootstrapDone) {
    return supabase.auth.getSession().then(({ data }) => data.session);
  }
  if (!bootstrapPromise) {
    bootstrapPromise = new Promise((resolve) => {
      authLog("bootstrap waiting for INITIAL_SESSION");
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (event !== "INITIAL_SESSION") return;
        bootstrapDone = true;
        subscription.unsubscribe();
        authLog("bootstrap ready", {
          hasSession: !!session,
          userPrefix: authUserPrefix(session?.user?.id),
        });
        resolve(session);
      });
    });
  }
  return bootstrapPromise;
}

export type AuthBootstrapState = {
  ready: boolean;
  session: Session | null;
};

/** Client hook: wait for INITIAL_SESSION, then track sign-in/out. */
export function subscribeAuthBootstrap(
  onChange: (state: AuthBootstrapState) => void,
): () => void {
  let active = true;

  void ensureAuthBootstrapped().then((session) => {
    if (active) onChange({ ready: true, session });
  });

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    if (!bootstrapDone && event !== "INITIAL_SESSION") return;
    if (event === "INITIAL_SESSION") {
      bootstrapDone = true;
      authLog("bootstrap ready (listener)", {
        hasSession: !!session,
        userPrefix: authUserPrefix(session?.user?.id),
      });
    }
    if (
      event === "INITIAL_SESSION" ||
      event === "SIGNED_IN" ||
      event === "SIGNED_OUT" ||
      event === "TOKEN_REFRESHED"
    ) {
      authLog("session update", {
        event,
        hasSession: !!session,
        userPrefix: authUserPrefix(session?.user?.id),
      });
      onChange({ ready: true, session });
    }
  });

  return () => {
    active = false;
    subscription.unsubscribe();
  };
}

/** Test-only reset */
export function resetAuthBootstrapForTests(): void {
  bootstrapDone = false;
  bootstrapPromise = null;
}
