import { act } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

import { LoginDialogProvider } from "@/components/auth/login-dialog";
import { SessionProvider } from "@/components/auth/session-provider";
import { LikeStoreProvider } from "@/components/like/like-provider";
import type { LikeStoreDeps } from "@/components/like/like-store";
import type { Session, Viewer } from "@/domain/session/session";
import { toUserRef } from "@/domain/user/user";

import { renderWithIntl } from "./render";

/**
 * Renders a component inside the app's client providers (session, login dialog, like store), as
 * the root layout does. Test files must mock `next/navigation`, `@/domain/session/session.actions`
 * and `@/domain/like/like.actions` (they reach the server), and usually `@/chain`.
 */
export async function renderWithApp(
  ui: ReactElement,
  {
    session = null,
    google = null,
    googleOffered = false,
    likeDeps,
  }: { session?: Session | null; google?: Viewer["google"]; googleOffered?: boolean; likeDeps?: Partial<LikeStoreDeps> } = {},
) {
  const sessionPromise = Promise.resolve<Viewer>({ session, google, googleOffered });
  function Providers({ children }: { children: ReactNode }) {
    return (
      <SessionProvider viewerPromise={sessionPromise}>
        <LoginDialogProvider>
          <LikeStoreProvider deps={likeDeps}>{children}</LikeStoreProvider>
        </LoginDialogProvider>
      </SessionProvider>
    );
  }
  // The session streams in behind a Suspense boundary, as in the app: render inside an awaited
  // act so React retries the boundary once the promise resolves, and the providers have it.
  let result: ReturnType<typeof renderWithIntl> | undefined;
  await act(async () => {
    result = renderWithIntl(<Providers>{ui}</Providers>);
    await sessionPromise;
  });
  return result as ReturnType<typeof renderWithIntl>;
}

/** A logged-in wallet session for tests. */
export function testSession(account = "alice"): Session {
  return { account, user: toUserRef(account), method: "wallet", signing: "wallet", signingState: "wallet-login", provider: "keychain" };
}

/** A Google-linked session whose actions the server signs (the app account has posting authority). */
export function testServerSession(account = "alice"): Session {
  return { account, user: toUserRef(account), method: "google", signing: "server", signingState: "server", provider: null };
}
