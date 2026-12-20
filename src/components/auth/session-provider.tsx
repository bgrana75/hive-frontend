"use client";

import { createContext, Suspense, use, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import type { Session } from "@/domain/session/session";

/**
 * The logged-in user, for Client Components. The root layout passes the session as a promise it
 * does not await (Next.js "Authentication with Cache Components", step 3), so every page keeps its
 * static shell: the promise resolves in the streamed response, inside this provider's own
 * <Suspense>, and children never suspend on it.
 *
 * `session` is `undefined` until the promise resolves (show a neutral placeholder), then the
 * Session or null. Login and logout update it at once with `setSession`.
 */
interface SessionContextValue {
  session: Session | null | undefined;
  setSession: (session: Session | null) => void;
}

const SessionContext = createContext<SessionContextValue>({ session: undefined, setSession: () => {} });

export function SessionProvider({ sessionPromise, children }: { sessionPromise: Promise<Session | null>; children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const value = useMemo(() => ({ session, setSession }), [session]);
  return (
    <SessionContext value={value}>
      <Suspense fallback={null}>
        <ResolveSession promise={sessionPromise} onResolve={setSession} />
      </Suspense>
      {children}
    </SessionContext>
  );
}

function ResolveSession({ promise, onResolve }: { promise: Promise<Session | null>; onResolve: (session: Session | null) => void }) {
  const resolved = use(promise);
  useEffect(() => onResolve(resolved), [resolved, onResolve]);
  return null;
}

/** The current session: undefined while loading, null when logged out. */
export function useSession(): Session | null | undefined {
  return useContext(SessionContext).session;
}

export function useSetSession(): (session: Session | null) => void {
  return useContext(SessionContext).setSession;
}
