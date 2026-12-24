"use client";

import { createContext, Suspense, use, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { NO_VIEWER, type Session, type Viewer } from "@/domain/session/session";

/**
 * Who is using the site, for Client Components. The root layout passes the viewer as a promise it
 * does not await (Next.js "Authentication with Cache Components", step 3), so every page keeps its
 * static shell: the promise resolves in the streamed response, inside this provider's own
 * <Suspense>, and children never suspend on it.
 *
 * The viewer is `undefined` until the promise resolves (show a neutral placeholder), then the
 * Viewer: the Hive session (or null), the Google sign-in (its owner's email; or null) and whether
 * Google sign-in is offered. Login, linking and logout update it at once.
 */
interface SessionContextValue {
  viewer: Viewer | undefined;
  setViewer: (viewer: Viewer) => void;
}

const SessionContext = createContext<SessionContextValue>({ viewer: undefined, setViewer: () => {} });

export function SessionProvider({ viewerPromise, children }: { viewerPromise: Promise<Viewer>; children: ReactNode }) {
  const [viewer, setViewer] = useState<Viewer | undefined>(undefined);
  const value = useMemo(() => ({ viewer, setViewer }), [viewer]);
  return (
    <SessionContext value={value}>
      <Suspense fallback={null}>
        <ResolveViewer promise={viewerPromise} onResolve={setViewer} />
      </Suspense>
      {children}
    </SessionContext>
  );
}

function ResolveViewer({ promise, onResolve }: { promise: Promise<Viewer>; onResolve: (viewer: Viewer) => void }) {
  const resolved = use(promise);
  useEffect(() => onResolve(resolved), [resolved, onResolve]);
  return null;
}

/** The current Hive session: undefined while loading, null when there is none (also a Google sign-in without a link). */
export function useSession(): Session | null | undefined {
  const { viewer } = useContext(SessionContext);
  return viewer === undefined ? undefined : viewer.session;
}

/** The whole viewer (session, Google sign-in, whether Google is offered): undefined while loading. */
export function useViewer(): Viewer | undefined {
  return useContext(SessionContext).viewer;
}

/** Whether the composers offer video uploads (the site's switch and key; false while the viewer loads). */
export function useVideoUploadOffered(): boolean {
  return useContext(SessionContext).viewer?.videoUploadOffered ?? false;
}

export function useSetViewer(): (viewer: Viewer) => void {
  return useContext(SessionContext).setViewer;
}

/**
 * Sets the Hive session after a wallet login (a wallet login replaces a Google sign-in in this
 * browser) or clears everything after logout. Whether Google is offered is kept.
 */
export function useSetSession(): (session: Session | null) => void {
  const { viewer, setViewer } = useContext(SessionContext);
  const googleOffered = viewer?.googleOffered ?? false;
  const creationOffered = viewer?.creationOffered ?? false;
  const videoUploadOffered = viewer?.videoUploadOffered ?? false;
  return useCallback(
    (session: Session | null) => setViewer({ ...NO_VIEWER, session, googleOffered, creationOffered, videoUploadOffered }),
    [setViewer, googleOffered, creationOffered, videoUploadOffered],
  );
}
