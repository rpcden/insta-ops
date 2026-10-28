import { useEffect, useState } from "react";
import type { AuthBootstrapState } from "@/lib/auth-bootstrap.client";
import { subscribeAuthBootstrap } from "@/lib/auth-bootstrap.client";

export function useAuthBootstrap(): AuthBootstrapState {
  const [state, setState] = useState<AuthBootstrapState>({ ready: false, session: null });

  useEffect(() => subscribeAuthBootstrap(setState), []);

  return state;
}
