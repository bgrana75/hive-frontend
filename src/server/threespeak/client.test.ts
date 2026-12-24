import { describe, expect, it, vi } from "vitest";

import { THREESPEAK_USER_AGENT } from "@/config/threespeak";
import { createCircuitBreaker } from "@/server/circuit-breaker";

import { createThreeSpeakClient, parseShortsPage, ThreeSpeakError } from "./client";
import latest from "./samples/shortssorted-chrono.json";
import user from "./samples/shorts-user.json";

/** The 3Speak read gateway against recorded real answers (2026-12-24) and a mocked fetch: nothing is sent anywhere. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function client(reply: Response | Error | (() => Response | Error)) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void input;
    void init;
    const answer = typeof reply === "function" ? reply() : reply;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const api = createThreeSpeakClient({ baseUrl: "https://read.example", fetch: fetchMock, breaker: createCircuitBreaker({ failureThreshold: 2, cooldownMs: 60_000 }) });
  return { api, fetchMock };
}

describe("parseShortsPage", () => {
  it("reads the newest-shorts listing: asset, Hive post, time, still, tags, app", () => {
    const page = parseShortsPage(latest);
    expect(page).toMatchObject({ page: 1, totalPages: 8, total: 784, dropped: 0 });
    expect(page.shorts).toHaveLength(4);
    expect(page.shorts[0]).toEqual({
      owner: "dilshadi4",
      permlink: "5u3xu7ku",
      embedUrl: "@dilshadi4/church-on-fireee-lol-239",
      createdAt: expect.any(Date),
      thumbnailUrl: expect.stringMatching(/^https:\/\//),
      tags: ["hive-181335", "probably", "nothing"],
      app: "3speak-tv",
    });
    expect(page.shorts.map(({ app }) => app)).toEqual(["3speak-tv", "ecency", "snapie-mobile", "ecency"]);
  });

  it("reads one account's listing", () => {
    const page = parseShortsPage(user);
    expect(page.shorts.map(({ embedUrl }) => embedUrl)).toEqual(["@natureoflive/bulan-purnama-bersinar-412", "@natureoflive/work-without-having-to-brin-58"]);
  });

  it("drops an item that does not parse and counts it, keeping the rest", () => {
    const body = { ...latest, shorts: [...latest.shorts, { owner: "x" }, { ...latest.shorts[0], createdAt: "yesterday" }] };
    const page = parseShortsPage(body);
    expect(page.shorts).toHaveLength(4);
    expect(page.dropped).toBe(2);
  });

  it("refuses an answer that is not a page", () => {
    expect(() => parseShortsPage({ success: false, error: "nope" })).toThrow(ThreeSpeakError);
    expect(() => parseShortsPage(null)).toThrow(ThreeSpeakError);
  });
});

describe("createThreeSpeakClient", () => {
  it("asks for the newest shorts in time order, safe for work, with a generic user agent and no credentials", async () => {
    const { api, fetchMock } = client(json(latest));
    await api.latestShorts(2, 500);
    const [url, init] = fetchMock.mock.calls[0];
    const sent = new URL(String(url));
    expect(sent.origin + sent.pathname).toBe("https://read.example/shortssorted");
    expect(Object.fromEntries(sent.searchParams)).toEqual({ chrono: "1", nsfw: "false", page: "2", limit: "100" });
    expect(sent.searchParams.has("currentuser")).toBe(false);
    expect(init?.headers).toEqual({ accept: "application/json", "user-agent": THREESPEAK_USER_AGENT });
    expect(init?.credentials).toBe("omit");
  });

  it("asks for one account's shorts by name, escaped", async () => {
    const { api, fetchMock } = client(json(user));
    await api.userShorts("natureoflive", 1, 10);
    const sent = new URL(String(fetchMock.mock.calls[0][0]));
    expect(sent.pathname).toBe("/shorts/natureoflive");
    expect(sent.searchParams.get("limit")).toBe("10");
  });

  it("names a failure by its kind, and stops asking after two in a row", async () => {
    const { api, fetchMock } = client(() => json({}, 502));
    await expect(api.latestShorts(1, 10)).rejects.toMatchObject({ kind: "unavailable" });
    await expect(api.latestShorts(1, 10)).rejects.toMatchObject({ kind: "unavailable" });
    await expect(api.latestShorts(1, 10)).rejects.toMatchObject({ kind: "circuit-open" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports a timeout as one", async () => {
    const timeout = new Error("timed out");
    timeout.name = "TimeoutError";
    const { api } = client(timeout);
    await expect(api.latestShorts(1, 10)).rejects.toMatchObject({ kind: "timeout" });
  });

  it("reports an answer that is not a page as invalid", async () => {
    const { api } = client(json({ hello: "world" }));
    await expect(api.latestShorts(1, 10)).rejects.toMatchObject({ kind: "invalid" });
  });
});
