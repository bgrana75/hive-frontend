import { act, screen, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

import { LoginDialogProvider } from "@/components/auth/login-dialog";
import { SessionProvider } from "@/components/auth/session-provider";
import { PostingProvider, type PostingDeps } from "@/components/content/posting-provider";
import { LikeStoreProvider } from "@/components/like/like-provider";
import type { LikeStoreDeps } from "@/components/like/like-store";
import { WalletActionsProvider } from "@/components/wallet/wallet-actions-provider";
import type { Session, Viewer } from "@/domain/session/session";
import { toUserRef } from "@/domain/user/user";

import { renderWithIntl } from "./render";

/**
 * Renders a component inside the app's client providers (session, login dialog, like store,
 * posting stores), as the root layout does. Test files must mock `next/navigation`,
 * `@/domain/session/session.actions`, `@/domain/signing/posting.actions` and
 * `@/domain/vote/vote.actions` (they reach the server), plus `@/domain/wallet/wallet.actions` when a Tip or
 * wallet dialog opens,, and usually `@/chain`. Viewer state
 * and vote counts answer "unknown", the vote context and the joined communities are empty unless `postingDeps`
 * say otherwise.
 */
export async function renderWithApp(
  ui: ReactElement,
  {
    session = null,
    google = null,
    googleOffered = false,
    videoUploadOffered = false,
    likeDeps,
    postingDeps,
  }: {
    session?: Session | null;
    google?: Viewer["google"];
    googleOffered?: boolean;
    videoUploadOffered?: boolean;
    likeDeps?: Partial<LikeStoreDeps>;
    postingDeps?: PostingDeps;
  } = {},
) {
  const sessionPromise = Promise.resolve<Viewer>({ session, google, googleOffered, creationOffered: false, videoUploadOffered });
  function Providers({ children }: { children: ReactNode }) {
    return (
      <SessionProvider viewerPromise={sessionPromise}>
        <LoginDialogProvider>
          <LikeStoreProvider deps={likeDeps}>
            <PostingProvider
              deps={{
                ...TEST_POSTING_DEPS,
                ...postingDeps,
                vote: { ...TEST_POSTING_DEPS.vote, ...postingDeps?.vote },
                joined: { ...TEST_POSTING_DEPS.joined, ...postingDeps?.joined },
              }}
            >
              <WalletActionsProvider>{children}</WalletActionsProvider>
            </PostingProvider>
          </LikeStoreProvider>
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

const TEST_POSTING_DEPS: PostingDeps = {
  fetchState: async () => null,
  fetchVoteCounts: async () => null,
  vote: { loadContext: async () => null, savePreferences: async () => undefined },
  joined: { fetchJoined: async () => null },
};

/** A logged-in wallet session for tests. */
export function testSession(account = "alice"): Session {
  return { account, user: toUserRef(account), method: "wallet", signing: "wallet", signingState: "wallet-login", provider: "keychain", custodial: false };
}

/** A Google-linked session whose actions the server signs (the app account has posting authority). */
export function testServerSession(account = "alice"): Session {
  return { account, user: toUserRef(account), method: "google", signing: "server", signingState: "server", provider: null, custodial: false };
}

/**
 * The heart of the like control whose count shows `count` (the count is its own button, named
 * "5 likes. Show who liked"). `hidden`: also while a dialog hides the page.
 */
export function likeHeart(count: number, { hidden = false } = {}): HTMLElement {
  const name = count === 0 ? "No likes yet. Show who liked" : `${count.toLocaleString("en")} ${count === 1 ? "like" : "likes"}. Show who liked`;
  const group = screen.getByRole("button", { name, hidden }).closest<HTMLElement>('[role="group"]');
  if (!group) throw new Error(`no like control with ${count} likes`);
  return within(group).getByRole("button", { name: "Like", hidden });
}
