import { beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_PROFILE, type InterestProfile } from "@/domain/interest-profile/interest-profile";
import type { HotCandidate } from "@/domain/post/post.data";
import { testSession } from "@/test/app-providers";

import { decodeForYouCursor, type SeenStats } from "./for-you";

/**
 * The For-you DAL: the session's account only; the public candidate snapshot; the stored profile
 * (built in the request only when there is none); follows and joins from the cached HafSQL reads,
 * whose failure leaves them out; personalisation off means no profile at all; the cards by id.
 */

const m = vi.hoisted(() => ({
  session: null as unknown,
  personalise: true,
  stored: null as InterestProfile | null,
  profileError: null as Error | null,
  built: vi.fn(),
  seen: new Map<number, SeenStats>(),
  seenArgs: [] as unknown[][],
  graph: { following: [] as string[], muted: [] as string[] } as { following: string[]; muted: string[]; listMuted?: string[]; degraded?: boolean } | Error,
  joined: [] as string[],
  candidates: [] as unknown[],
  summaries: vi.fn(),
}));

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => m.session }));
vi.mock("@/domain/reading/reading.data", () => ({
  getPersonalise: async () => m.personalise,
  seenStats: async (...args: unknown[]) => {
    m.seenArgs.push(args);
    return m.seen;
  },
}));
vi.mock("@/domain/interest-profile/interest-profile.data", () => ({
  readInterestProfile: async () => {
    if (m.profileError) throw m.profileError;
    return m.stored;
  },
  ensureInterestProfile: async (...args: unknown[]) => {
    m.built(...args);
    return m.stored ?? EMPTY_PROFILE;
  },
}));
vi.mock("./following.data", () => ({
  readFollowGraph: async () => {
    if (m.graph instanceof Error) throw m.graph;
    return m.graph;
  },
}));
vi.mock("@/domain/viewer/viewer.data", () => ({ readJoined: async () => m.joined, pendingActions: async () => [] }));
vi.mock("@/domain/post/post.data", () => ({
  getHotCandidates: async () => ({ asOf: new Date().toISOString(), candidates: m.candidates }),
  loadHotCandidates: async () => m.candidates,
  getPostSummariesByIds: async (ids: number[]) => {
    m.summaries(ids);
    return ids.map((id) => ({ id }));
  },
}));

const { getForYouFeed } = await import("./for-you.data");

const now = new Date();
const candidate = (id: number, author: string, overrides: Partial<HotCandidate> = {}): HotCandidate => ({
  id,
  author,
  community: null,
  tags: [],
  likes: 0,
  humanRepliers: 0,
  engagedRepliers: null,
  humanReplies: null,
  oneLinerReplies: null,
  seriesCount: null,
  templateCount: null,
  automatedAuthor: false,
  createdAt: new Date(now.getTime() - id * 3_600_000),
  ...overrides,
});

beforeEach(() => {
  m.session = testSession("me");
  m.personalise = true;
  m.stored = { ...EMPTY_PROFILE, authors: { carol: 3 }, signals: 1 };
  m.built.mockReset();
  m.profileError = null;
  m.summaries.mockReset();
  m.seen = new Map();
  m.seenArgs = [];
  m.graph = { following: [], muted: [] };
  m.joined = [];
  m.candidates = [candidate(1, "bob"), candidate(2, "me"), candidate(3, "carol"), candidate(4, "dave")];
});

describe("getForYouFeed", () => {
  it("is not-logged-in without a session, and reads nothing", async () => {
    m.session = null;
    expect(await getForYouFeed(null)).toEqual({ status: "not-logged-in" });
    expect(m.summaries).not.toHaveBeenCalled();
  });

  it("ranks the public candidates for the session's account: own posts out, interests first", async () => {
    const result = await getForYouFeed(null);
    expect(result.status === "ok" && result.mode).toBe("personal");
    expect(m.summaries).toHaveBeenCalledWith([3, 1, 4]);
    expect(m.seenArgs[0][0]).toBe("me");
    expect(m.built).not.toHaveBeenCalled();
  });

  it("builds the profile in the request only when none is stored; no signals = cold (Hot order)", async () => {
    m.stored = null;
    const result = await getForYouFeed(null);
    expect(m.built).toHaveBeenCalledWith("me", expect.any(Date));
    expect(result.status === "ok" && result.mode).toBe("cold");
    expect(m.summaries).toHaveBeenCalledWith([1, 3, 4]);
  });

  it("adds follows and leaves out muted authors; a failed HafSQL read leaves them out but still works", async () => {
    m.stored = null;
    m.graph = { following: ["dave"], muted: ["bob"] };
    await getForYouFeed(null);
    expect(m.summaries).toHaveBeenLastCalledWith([4, 3]);
    m.graph = new Error("hafsql down");
    const result = await getForYouFeed(null);
    expect(result.status).toBe("ok");
  });

  it("leaves out authors muted by a mute list the viewer follows, exactly like their own mutes", async () => {
    m.stored = null;
    m.graph = { following: ["dave"], muted: [], listMuted: ["bob"] };
    await getForYouFeed(null);
    expect(m.summaries).toHaveBeenLastCalledWith([4, 3]);
  });

  it("degraded graph whose list mutes could not be read: only the own mutes apply, nothing errors", async () => {
    m.stored = null;
    m.graph = { following: ["dave"], muted: [], listMuted: [], degraded: true };
    const result = await getForYouFeed(null);
    expect(result.status).toBe("ok");
    expect(m.summaries.mock.calls.at(-1)?.[0]).toContain(1);
  });

  it("is not personal when the user turned personalisation off: no profile read or built", async () => {
    m.personalise = false;
    const result = await getForYouFeed(null);
    expect(result.status === "ok" && result.mode).toBe("off");
    expect(m.built).not.toHaveBeenCalled();
    expect(m.summaries).toHaveBeenCalledWith([1, 3, 4]);
  });

  it("drops posts the viewer opened, and pages keep the first page's clock", async () => {
    m.seen = new Map([[3, { impressions: 1, opened: true }]]);
    m.candidates = Array.from({ length: 30 }, (_, index) => candidate(index + 1, `a${index}`));
    const first = await getForYouFeed(null);
    if (first.status !== "ok") throw new Error("expected a page");
    expect(m.summaries.mock.calls[0][0]).not.toContain(3);
    const cursor = decodeForYouCursor(first.page.nextCursor);
    expect(cursor?.asOf).toBe(first.page.asOf);
    await getForYouFeed(first.page.nextCursor);
    expect((m.seenArgs[1][2] as Date).toISOString()).toBe(first.page.asOf);
    const shown = [...m.summaries.mock.calls[0][0], ...m.summaries.mock.calls[1][0]];
    expect(new Set(shown).size).toBe(29);
  });

  it("falls back to Hot with exploration (cold) when the viewer's own rows cannot be read, e.g. tables not migrated yet", async () => {
    m.profileError = new Error('relation "interest_profile" does not exist');
    const result = await getForYouFeed(null);
    expect(result.status === "ok" && result.mode).toBe("cold");
    expect(m.summaries).toHaveBeenCalledWith([1, 3, 4]);
  });
});
