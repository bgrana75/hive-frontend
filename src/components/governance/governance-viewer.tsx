"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useRequireLogin } from "@/components/auth/use-require-login";
import { useWalletActions } from "@/components/wallet/wallet-actions-provider";
import type { WalletActionRequest } from "@/components/wallet/wallet-forms";
import { withProposalVote, withProxy, withWitnessVote, type GOVERNANCE_TAGS, type ViewerGovernance } from "@/domain/governance/governance";
import { refreshGovernance } from "@/domain/governance/governance.actions";

/**
 * The viewer's governance state on the governance pages: whom they vote for, their proxy, their
 * proposal votes. Read once per page from `/api/viewer/governance` (per user, so the lists stay
 * public and cached), changed at once after each vote the wallet sent (optimistic), and read again
 * with the lists once the chain has the vote (after the next blocks: 3.5 s and 10 s, as the wallet).
 */

export type ViewerGovernanceState =
  | { status: "logged-out" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; governance: ViewerGovernance };

interface GovernanceActions {
  state: ViewerGovernanceState;
  /** Opens the login dialog ("Log in to vote on governance"). */
  login: () => void;
  voteWitness: (witness: string, approve: boolean) => void;
  setProxy: () => void;
  clearProxy: () => void;
  voteProposal: (proposal: { id: number; title: string }, approve: boolean) => void;
}

/** The fetch, replaceable in tests and /dev/ui. */
export type ViewerGovernanceLoader = () => Promise<ViewerGovernance | null>;

const loadFromApi: ViewerGovernanceLoader = async () => {
  const response = await fetch("/api/viewer/governance", { cache: "no-store" });
  if (!response.ok) return null;
  const body = (await response.json()) as { governance?: ViewerGovernance };
  return body.governance ?? null;
};

/** When the lists and the viewer's state are read again after a vote: after the next block, and once more. */
const REFRESH_AFTER_MS = [3_500, 10_000];

const stateOf = (governance: ViewerGovernance | null, account: string): ViewerGovernanceState =>
  governance && governance.account === account ? { status: "ready", governance } : { status: "error" };

const Context = createContext<GovernanceActions | null>(null);

export function GovernanceViewerProvider({
  children,
  load = loadFromApi,
  demoState,
}: {
  children: ReactNode;
  load?: ViewerGovernanceLoader;
  /** /dev/ui only: show this state instead of the session's. */
  demoState?: ViewerGovernanceState;
}) {
  const session = useSession();
  const account = session?.account ?? null;
  const router = useRouter();
  const requireLogin = useRequireLogin();
  const wallet = useWalletActions();
  const [loaded, setLoaded] = useState<{ account: string; state: ViewerGovernanceState } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const read = useCallback(
    (forAccount: string) =>
      load()
        .catch(() => null)
        .then((governance) => ({ account: forAccount, state: stateOf(governance, forAccount) })),
    [load],
  );

  useEffect(() => {
    if (!account || demoState) return;
    let live = true;
    void read(account).then((next) => {
      if (live) setLoaded(next);
    });
    return () => {
      live = false;
    };
  }, [account, read, demoState]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const state = useMemo<ViewerGovernanceState>(
    () => demoState ?? (session === undefined ? { status: "loading" } : !account ? { status: "logged-out" } : loaded?.account === account ? loaded.state : { status: "loading" }),
    [demoState, session, account, loaded],
  );

  /** After a sent vote: the new state now, the chain's (and the lists' new totals) shortly after. */
  const afterVote = useCallback(
    (forAccount: string, list: keyof typeof GOVERNANCE_TAGS, change: (governance: ViewerGovernance) => ViewerGovernance) => {
      setLoaded((current) =>
        current?.account === forAccount && current.state.status === "ready" ? { account: forAccount, state: { status: "ready", governance: change(current.state.governance) } } : current,
      );
      timers.current.forEach(clearTimeout);
      timers.current = REFRESH_AFTER_MS.map((ms, index) =>
        setTimeout(() => {
          void refreshGovernance(list).then((result) => {
            if (!result.success) return;
            router.refresh();
            // The last read also takes the chain's own state for the viewer (the optimistic one until then).
            if (index === REFRESH_AFTER_MS.length - 1) void read(forAccount).then(setLoaded);
          });
        }, ms),
      );
    },
    [router, read],
  );

  const send = useCallback(
    (request: WalletActionRequest, list: keyof typeof GOVERNANCE_TAGS, change: (governance: ViewerGovernance) => ViewerGovernance) =>
      requireLogin("govern", (current) => wallet.open(request, null, { onDone: () => afterVote(current.account, list, change) }))(),
    [requireLogin, wallet, afterVote],
  );

  const value = useMemo<GovernanceActions>(
    () => ({
      state,
      login: () => requireLogin("govern")(),
      voteWitness: (witness, approve) => send({ kind: "witness-vote", witness, approve }, "witnesses", (g) => withWitnessVote(g, witness, approve)),
      setProxy: () =>
        requireLogin("govern", (current) =>
          wallet.open({ kind: "witness-proxy" }, null, {
            // The proxy's name is the one in the signed operation.
            onDone: ({ operation: [name, op] }) => {
              if (name === "account_witness_proxy") afterVote(current.account, "witnesses", (g) => withProxy(g, op.proxy || null));
            },
          }),
        )(),
      clearProxy: () => send({ kind: "witness-proxy-clear" }, "witnesses", (g) => withProxy(g, null)),
      voteProposal: ({ id, title }, approve) => send({ kind: "proposal-vote", id, title, approve }, "proposals", (g) => withProposalVote(g, id, approve)),
    }),
    [state, send, requireLogin, wallet, afterVote],
  );

  return <Context value={value}>{children}</Context>;
}

export function useGovernanceViewer(): GovernanceActions {
  const context = useContext(Context);
  if (!context) throw new Error("useGovernanceViewer needs GovernanceViewerProvider (the governance layout)");
  return context;
}
