// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sampleProposalPage, sampleWitnessPage } from "@/app/[locale]/dev/ui/governance-sample";
import type { ViewerGovernance } from "@/domain/governance/governance";
import type { Session } from "@/domain/session/session";
import { renderWithApp, testServerSession, testSession } from "@/test/app-providers";
import { chainMock } from "@/test/chain-mock";

import { AccountGovernance } from "./account-governance";
import { GovernanceViewerProvider } from "./governance-viewer";
import { ProposalList } from "./proposal-list";
import { WitnessList } from "./witness-list";
import { WitnessViewerCard } from "./witness-viewer-card";

/**
 * Governance votes end to end over the fake wallet: the row's button opens the one wallet dialog,
 * the review shows exactly what will be signed, the active-key broadcast carries the exact
 * operation, and the row changes at once. A proxy turns witness voting off; a Google-only session
 * must connect a wallet; a custodial account is stopped. Nothing reaches a real chain or the signer.
 */

const m = vi.hoisted(() => ({
  refreshGovernance: vi.fn(),
  loadVotedWitnesses: vi.fn(),
  readWitnessVoters: vi.fn(),
  readAccountWitnessVotes: vi.fn(),
  readAccountProposalVotes: vi.fn(),
  loadMyWallet: vi.fn(),
  checkAccountExists: vi.fn(),
  router: { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() },
}));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, updateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({ useRouter: () => m.router, usePathname: () => "/witnesses" }));
vi.mock("@/domain/governance/governance.actions", () => ({
  refreshGovernance: m.refreshGovernance,
  loadMoreWitnesses: vi.fn(),
  loadMoreProposals: vi.fn(),
  lookupWitness: vi.fn(),
  loadVotedWitnesses: m.loadVotedWitnesses,
}));
vi.mock("@/client-chain/governance-reads", () => ({
  readWitnessVoters: m.readWitnessVoters,
  readAccountWitnessVotes: m.readAccountWitnessVotes,
  readAccountProposalVotes: m.readAccountProposalVotes,
}));
vi.mock("@/domain/wallet/wallet.actions", () => ({
  refreshWallet: vi.fn(),
  loadMyWallet: m.loadMyWallet,
  checkAccountExists: m.checkAccountExists,
  loadMoreWalletHistory: vi.fn(),
}));
vi.mock("@/domain/session/session.actions", () => ({ refreshViewer: vi.fn(), logout: vi.fn(), logoutEverywhere: vi.fn() }));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn(async () => ({ success: true })) }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const TX = "b".repeat(40);
const witnesses = sampleWitnessPage();
const proposals = sampleProposalPage();
const viewer = (overrides: Partial<ViewerGovernance> = {}): ViewerGovernance => ({ account: "alice", witnessVotes: [], proxy: null, proposalVotes: [], ...overrides });

beforeEach(() => {
  vi.clearAllMocks();
  m.refreshGovernance.mockResolvedValue({ success: true });
  m.checkAccountExists.mockResolvedValue({ success: true, data: { exists: true } });
  chainMock.isWalletConnected.mockResolvedValue(true);
  chainMock.broadcastWithActiveKey.mockResolvedValue({ ok: true, value: { txId: TX } });
});

async function renderGovernance(state: ViewerGovernance, session: Session = testSession("alice")) {
  const user = userEvent.setup();
  await renderWithApp(
    <GovernanceViewerProvider load={async () => state}>
      <WitnessViewerCard />
      <WitnessList initialPage={witnesses} />
      <ProposalList tab="active" initialPage={proposals} />
    </GovernanceViewerProvider>,
    { session },
  );
  return user;
}

async function approve(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole("dialog");
  await user.click(await within(dialog).findByRole("button", { name: "Approve in wallet" }));
  return dialog;
}

async function close(user: ReturnType<typeof userEvent.setup>) {
  const dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1) as HTMLElement);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

describe("witness votes", () => {
  it("votes for a witness through the wallet dialog with the exact operation, then shows the vote", async () => {
    const user = await renderGovernance(viewer());
    expect(await screen.findByText("You vote for 0 of 30 witnesses.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Vote for @gtg" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Vote for a witness")).toBeTruthy();
    expect(within(dialog).getByText("@gtg")).toBeTruthy();
    expect(within(dialog).getByText(/You can vote for up to 30 witnesses/)).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();

    await approve(user);
    expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [["account_witness_vote", { account: "alice", witness: "gtg", approve: true }]]);
    expect(await within(dialog).findByText(TX)).toBeTruthy();
    expect(within(dialog).getByText("The list updates once the next blocks are in, in a few seconds.")).toBeTruthy();
    // Governance needs no balances.
    expect(m.loadMyWallet).not.toHaveBeenCalled();
    await close(user);
    expect(screen.getByRole("button", { name: "Remove your vote for @gtg" })).toBeTruthy();
    expect(screen.getByText("You vote for 1 of 30 witnesses.")).toBeTruthy();
  });

  it("removes a vote with approve false", async () => {
    const user = await renderGovernance(viewer({ witnessVotes: ["gtg"] }));
    await user.click(await screen.findByRole("button", { name: "Remove your vote for @gtg" }));
    expect(within(await screen.findByRole("dialog")).getByText("Remove witness vote")).toBeTruthy();
    await approve(user);
    expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [["account_witness_vote", { account: "alice", witness: "gtg", approve: false }]]);
    await close(user);
    expect(await screen.findByRole("button", { name: "Vote for @gtg" })).toBeTruthy();
  });

  it("refuses a 31st vote but still allows removing one", async () => {
    const thirty = Array.from({ length: 29 }, (_, index) => `voted${index}`).concat("gtg");
    await renderGovernance(viewer({ witnessVotes: thirty }));
    await screen.findByText("You vote for 30 of 30 witnesses.");
    expect((screen.getByRole("button", { name: "Vote for @ocd-witness" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Remove your vote for @gtg" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("with a proxy, witness voting is off, explained, and Clear proxy sends the empty proxy", async () => {
    const user = await renderGovernance(viewer({ proxy: "blocktrades" }));
    expect(await screen.findByText(/While a proxy is set/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Vote for @gtg" }) as HTMLButtonElement).disabled).toBe(true);

    await user.click(screen.getByRole("button", { name: "Clear proxy" }));
    expect(within(await screen.findByRole("dialog")).getByText("You vote for witnesses yourself again. You start with no witness votes.")).toBeTruthy();
    await approve(user);
    expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [["account_witness_proxy", { account: "alice", proxy: "" }]]);
    await close(user);
    await waitFor(() => expect((screen.getByRole("button", { name: "Vote for @gtg" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("sets a proxy after checking the account, and the card follows it", async () => {
    const user = await renderGovernance(viewer({ witnessVotes: ["gtg"] }));
    await user.click(await screen.findByRole("button", { name: "Set a proxy" }));
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText("Proxy account");
    await user.type(field, "alice");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("This is your own account.")).toBeTruthy();

    await user.clear(field);
    await user.type(field, "@Bob");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(m.checkAccountExists).toHaveBeenCalledWith("bob");
    expect(await within(dialog).findByText(/your own witness votes are cleared/)).toBeTruthy();
    await approve(user);
    expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [["account_witness_proxy", { account: "alice", proxy: "bob" }]]);
    await close(user);
    expect(await screen.findByText(/Your witness votes follow/)).toBeTruthy();
  });
});

describe("Your votes filter", () => {
  const list = () => screen.getByRole("list", { name: "Witnesses by votes" });
  const names = () => within(list()).getAllByRole("link").map((link) => link.textContent).filter((text) => text?.startsWith("@"));

  it("shows only the viewer's witnesses, reads the ones beyond the loaded list once, with their rank", async () => {
    const deep = { ...witnesses.witnesses[1], rank: 412, account: { ...witnesses.witnesses[1].account, name: "deepwitness" } };
    m.loadVotedWitnesses.mockResolvedValue({ success: true, data: [{ witnesses: [deep], cursor: null, asOf: witnesses.asOf }] });
    const user = await renderGovernance(viewer({ witnessVotes: ["deepwitness", "gtg"] }));
    await user.click(await screen.findByRole("tab", { name: "Your votes" }));

    expect(m.loadVotedWitnesses).toHaveBeenCalledWith(["deepwitness"]);
    await screen.findByRole("button", { name: "Remove your vote for @deepwitness" });
    expect(screen.queryByRole("button", { name: "Vote for @ocd-witness" })).toBeNull();
    const rows = within(list()).getAllByRole("listitem");
    expect(rows.map((row) => Number(/#(\d+)/.exec(row.textContent ?? "")?.[1]))).toEqual([3, 412]);

    // Back to All and again: nothing read twice.
    await user.click(screen.getByRole("tab", { name: "All" }));
    expect(screen.getByRole("button", { name: "Vote for @ocd-witness" })).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Your votes" }));
    expect(m.loadVotedWitnesses).toHaveBeenCalledTimes(1);
  });

  it("needs no read when every voted witness is loaded; a removed vote leaves the list at once", async () => {
    const user = await renderGovernance(viewer({ witnessVotes: ["gtg", "ocd-witness"] }));
    await user.click(await screen.findByRole("tab", { name: "Your votes" }));
    expect(m.loadVotedWitnesses).not.toHaveBeenCalled();
    expect(names()).toEqual(["@ocd-witness", "@gtg"]);

    await user.click(screen.getByRole("button", { name: "Remove your vote for @gtg" }));
    await approve(user);
    await close(user);
    expect(names()).toEqual(["@ocd-witness"]);
  });

  it("says so when the viewer votes for nobody, with nothing to read", async () => {
    const user = await renderGovernance(viewer());
    await user.click(await screen.findByRole("tab", { name: "Your votes" }));
    expect(screen.getByText("You vote for no witnesses")).toBeTruthy();
    expect(m.loadVotedWitnesses).not.toHaveBeenCalled();
  });

  it("under a proxy, the empty list names the proxy", async () => {
    const user = await renderGovernance(viewer({ proxy: "blocktrades" }));
    await user.click(await screen.findByRole("tab", { name: "Your votes" }));
    expect(screen.getByText("Your proxy votes for you")).toBeTruthy();
    expect(screen.getByText("While @blocktrades is your proxy, you have no witness votes of your own.")).toBeTruthy();
  });

  it("a failed read says so and can be tried again", async () => {
    m.loadVotedWitnesses.mockResolvedValueOnce({ success: false, error: "unavailable" });
    const user = await renderGovernance(viewer({ witnessVotes: ["gtg", "faraway"] }));
    await user.click(await screen.findByRole("tab", { name: "Your votes" }));
    expect(await screen.findByText("Some of your witnesses could not be read just now.")).toBeTruthy();
    m.loadVotedWitnesses.mockResolvedValueOnce({ success: true, data: [] });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("Some of your witnesses could not be read just now.")).toBeNull());
    expect(m.loadVotedWitnesses).toHaveBeenLastCalledWith(["faraway"]);
  });
});

describe("who votes for a witness", () => {
  it("opens the voters, heaviest first with weight and the proxied part, then newest and more pages", async () => {
    const voter = (name: string, weight: string, proxied: string) => ({
      voter: { name, avatarUrl: "", profileUrl: `/@${name}` },
      weightHp: { units: weight, symbol: "HP" as const },
      proxiedHp: { units: proxied, symbol: "HP" as const },
      votedAt: "2026-12-01T00:00:00.000Z",
    });
    m.readWitnessVoters.mockImplementation(async (_w: string, _sort: string, cursor: string | null) =>
      cursor
        ? { voters: [voter("third", "1000", "0")], next: null, total: 3, asOf: "2026-12-28T00:00:00.000Z" }
        : { voters: [voter("whale", "12500000000", "10000000000"), voter("minnow", "2000", "0")], next: "2", total: 3, asOf: "2026-12-28T00:00:00.000Z" },
    );
    const user = await renderGovernance(viewer());
    await user.click(screen.getByRole("button", { name: "Who votes for @gtg" }));
    const list = await screen.findByRole("list", { name: "Voters" });
    expect(m.readWitnessVoters).toHaveBeenCalledWith("gtg", "weight", null);
    expect(within(list).getAllByRole("listitem").map((row) => row.getAttribute("data-account"))).toEqual(["whale", "minnow"]);
    expect(within(list).getByText("12.5M HP")).toBeTruthy();
    expect(within(list).getByText("incl. 10M HP proxied")).toBeTruthy();
    expect(screen.getByText("3 accounts vote directly")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(3));
    await user.click(screen.getByRole("tab", { name: "Newest" }));
    await waitFor(() => expect(m.readWitnessVoters).toHaveBeenLastCalledWith("gtg", "newest", null));
  });
});

async function renderGovernanceTab(state: ViewerGovernance) {
  const user = userEvent.setup();
  await renderWithApp(<AccountGovernance account="bob" loadViewer={async () => state} />, { session: testSession(state.account) });
  return user;
}

describe("a profile's Governance tab", () => {
  it("opens on Witnesses with rank and count; Proposals is read only once opened, and kept when switching back", async () => {
    m.readAccountWitnessVotes.mockResolvedValue({ proxy: null, witnesses: { ...witnesses, witnesses: [witnesses.witnesses[2]] } });
    m.readAccountProposalVotes.mockResolvedValue([proposals.proposals[0], proposals.proposals[1]]);
    const user = userEvent.setup();
    await renderWithApp(<AccountGovernance account="bob" />, { session: null });
    const witnessList = await screen.findByRole("list", { name: "Witnesses @bob votes for" });
    expect(within(witnessList).getByText("@gtg")).toBeTruthy();
    expect(Number(/#(\d+)/.exec(within(witnessList).getByRole("listitem").textContent ?? "")?.[1])).toBe(3);
    expect(screen.getByText("1 witness vote")).toBeTruthy();
    expect((await screen.findByRole("tab", { name: "Witnesses, 1" })).getAttribute("aria-selected")).toBe("true");
    expect(m.readAccountWitnessVotes).toHaveBeenCalledWith("bob");
    expect(m.readAccountProposalVotes).not.toHaveBeenCalled();

    await user.click(screen.getByRole("tab", { name: "Proposals" }));
    const proposalList = await screen.findByRole("list", { name: "Current proposals @bob supports" });
    expect(within(proposalList).getByText("Hive Keychain Development Proposal 2026")).toBeTruthy();
    expect(screen.getByText("Current proposals · 2")).toBeTruthy();
    expect(screen.getByText("Past proposals")).toBeTruthy();
    expect(screen.getByText("@bob supports no ended proposal.")).toBeTruthy();
    expect(await screen.findByRole("tab", { name: "Proposals, 2" })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Witnesses, 1" }));
    await user.click(screen.getByRole("tab", { name: "Proposals, 2" }));
    expect(m.readAccountWitnessVotes).toHaveBeenCalledTimes(1);
    expect(m.readAccountProposalVotes).toHaveBeenCalledTimes(1);
  });

  it("keeps the proxy under Witnesses, with no count; an empty Proposals says so", async () => {
    m.readAccountWitnessVotes.mockResolvedValue({ proxy: "blocktrades", witnesses: { witnesses: [], cursor: null, asOf: witnesses.asOf } });
    m.readAccountProposalVotes.mockResolvedValue([]);
    const user = userEvent.setup();
    await renderWithApp(<AccountGovernance account="bob" />, { session: null });
    expect(await screen.findByText(/witness votes follow/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "@blocktrades" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Witnesses" })).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Proposals" }));
    expect(await screen.findByText("No proposals supported")).toBeTruthy();
  });

  it("separates ended proposals, latest end first, without a vote control but with the viewer's support, and collapses a long list", async () => {
    m.readAccountWitnessVotes.mockResolvedValue({ proxy: null, witnesses: { witnesses: [], cursor: null, asOf: witnesses.asOf } });
    const active = proposals.proposals[0];
    const ended = Array.from({ length: 12 }, (_, index) => ({
      ...active,
      id: 100 + index,
      title: `Ended ${index}`,
      status: "expired" as const,
      funding: null,
      end: new Date(Date.UTC(2025, index, 1)).toISOString(),
    }));
    m.readAccountProposalVotes.mockResolvedValue([...ended, active]);
    const user = await renderGovernanceTab(viewer({ account: "alice", proposalVotes: [111] }));
    await user.click(screen.getByRole("tab", { name: "Proposals" }));
    const pastList = await screen.findByRole("list", { name: "Ended proposals @bob supports" });
    const titles = () => within(pastList).getAllByRole("link").map((link) => link.textContent).filter((text) => text?.startsWith("Ended"));
    expect(titles()).toEqual(["Ended 11", "Ended 10", "Ended 9", "Ended 8", "Ended 7", "Ended 6", "Ended 5", "Ended 4", "Ended 3", "Ended 2"]);
    expect(within(pastList).queryByRole("button")).toBeNull();
    // The viewer supports #111: the badge stays, no Remove support.
    expect(within(within(pastList).getAllByRole("listitem")[0]).getByText("Your support")).toBeTruthy();
    const current = screen.getByRole("list", { name: "Current proposals @bob supports" });
    expect(within(current).getByRole("button", { name: "Support proposal #373" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show all 12" }));
    expect(titles()).toHaveLength(12);
  });

  it("offers Try again when no node answered", async () => {
    m.readAccountWitnessVotes.mockRejectedValue(new Error("down"));
    await renderWithApp(<AccountGovernance account="bob" />, { session: null });
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("proposal votes", () => {
  it("an ended proposal on the Proposals page shows the viewer's support without a control", async () => {
    const ended = { ...proposals.proposals[0], id: 200, status: "expired" as const, funding: null };
    await renderWithApp(
      <GovernanceViewerProvider load={async () => viewer({ proposalVotes: [200] })}>
        <ProposalList tab="expired" initialPage={{ proposals: [ended], cursor: null, asOf: proposals.asOf }} />
      </GovernanceViewerProvider>,
      { session: testSession("alice") },
    );
    expect(await screen.findByText("Your support")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /proposal #200/ })).toBeNull();
  });

  it("supports and removes support with update_proposal_votes, showing the title in the review", async () => {
    const user = await renderGovernance(viewer({ proposalVotes: [379] }));
    await user.click(await screen.findByRole("button", { name: "Support proposal #373" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("#373 Hive Keychain Development Proposal 2026")).toBeTruthy();
    await approve(user);
    expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [["update_proposal_votes", { voter: "alice", proposal_ids: [373], approve: true, extensions: [] }]]);
    await close(user);
    expect(await screen.findByRole("button", { name: "Remove your support for proposal #373" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Remove your support for proposal #379" }));
    await approve(user);
    expect(chainMock.broadcastWithActiveKey).toHaveBeenLastCalledWith("alice", [["update_proposal_votes", { voter: "alice", proposal_ids: [379], approve: false, extensions: [] }]]);
  });
});

describe("who may vote", () => {
  it("a Google-only session is told governance votes need its own wallet", async () => {
    chainMock.isWalletConnected.mockResolvedValue(false);
    const user = await renderGovernance(viewer(), testServerSession("alice"));
    await user.click(await screen.findByRole("button", { name: "Vote for @gtg" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("This needs your Hive wallet")).toBeTruthy();
    expect(within(dialog).getByText(/Governance votes need your active key/)).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });

  it("a custodial account is asked to claim its keys first", async () => {
    const user = await renderGovernance(viewer({ account: "newbie" }), { ...testServerSession("newbie"), custodial: true });
    await user.click(await screen.findByRole("button", { name: "Vote for @gtg" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Claim your keys first")).toBeTruthy();
    expect(within(dialog).getByText(/Governance votes need your own keys/)).toBeTruthy();
    expect(chainMock.isWalletConnected).not.toHaveBeenCalled();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });

  it("logged out, the card asks to log in and the vote opens the login dialog", async () => {
    const user = userEvent.setup();
    await renderWithApp(
      <GovernanceViewerProvider load={async () => null}>
        <WitnessViewerCard />
        <WitnessList initialPage={witnesses} />
      </GovernanceViewerProvider>,
      { session: null },
    );
    expect(await screen.findByText("Log in to vote for the witnesses who run Hive.")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Your votes" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Vote for @gtg" }));
    expect(await screen.findByText(/Log in to vote on governance/i)).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });
});
