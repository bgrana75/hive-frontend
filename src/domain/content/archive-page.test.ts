import { describe, expect, it, vi } from "vitest";

import { afterId, archivePage, decodeArchiveCursor, encodeArchiveCursor, isChainCursor, type ArchivePageSources, type ChainAfter } from "./content";

/** The one pagination of a list over the mirror, then the chain (profile tabs, a community's or topic's New). */

type Row = { id: number; created_at: Date };
const row = (id: number, iso: string): Row => ({ id, created_at: new Date(iso) });

/** A chain item without a key (the pager de-duplicates only keyed items). */
type Item = { name: string; author?: string; permlink?: string };
const names = (items: readonly Item[]) => items.map(({ name }) => name);

function sources(mirrorRows: Row[], chainItems: string[] = [], nextBeforeId: number | null = null) {
  const mirror = vi.fn<ArchivePageSources<Row, Item>["mirror"]>(async (_after, limit) => mirrorRows.slice(0, limit));
  const chain = vi.fn<ArchivePageSources<Row, Item>["chain"]>(async (_after, limit) => ({
    items: chainItems.slice(0, limit).map((name) => ({ name })),
    next: afterId(nextBeforeId),
  }));
  return { mirror, chain };
}

describe("archivePage", () => {
  it("serves a full mirror page with a mirror cursor when there is more", async () => {
    const src = sources([row(5, "2026-12-20T10:00:00Z"), row(4, "2026-12-20T09:00:00Z"), row(3, "2026-12-20T08:00:00Z")]);
    const page = await archivePage(null, 2, src);
    expect(page.mirror.map(({ id }) => id)).toEqual([5, 4]);
    expect(page.chain).toEqual([]);
    expect(page.nextCursor).toEqual({ phase: "mirror", createdAt: "2026-12-20T09:00:00.000Z", id: 4 });
    expect(src.mirror).toHaveBeenCalledWith(null, 3);
    expect(src.chain).not.toHaveBeenCalled();
  });

  it("continues on the chain below the last mirrored item when the mirror ends exactly at a page", async () => {
    const src = sources([row(5, "2026-12-20T10:00:00Z"), row(4, "2026-12-20T09:00:00Z")]);
    const page = await archivePage(null, 2, src);
    expect(page.nextCursor).toEqual({ phase: "chain", beforeId: null, createdBefore: "2026-12-20T09:00:00.000Z" });
    expect(src.chain).not.toHaveBeenCalled();
  });

  it("fills a short mirror page from the chain with what is older", async () => {
    const src = sources([row(5, "2026-12-20T10:00:00Z")], ["a", "b", "c"], 77);
    const page = await archivePage(null, 3, src);
    expect(page.mirror).toHaveLength(1);
    expect(names(page.chain)).toEqual(["a", "b"]);
    expect(src.chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: new Date("2026-12-20T10:00:00Z"), last: null }, 2);
    expect(page.nextCursor).toEqual({ phase: "chain", beforeId: 77, createdBefore: null });
  });

  it("gives a quiet author a first page from the chain, and ends when the chain does", async () => {
    const src = sources([], ["a"], null);
    const page = await archivePage(null, 20, src);
    expect(names(page.chain)).toEqual(["a"]);
    expect(src.chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: null, last: null }, 20);
    expect(page.nextCursor).toBeNull();
  });

  it("reads only the chain on a chain cursor", async () => {
    const src = sources([row(1, "2026-12-20T10:00:00Z")], ["x"], 5);
    const page = await archivePage({ phase: "chain", beforeId: 9, createdBefore: null }, 20, src);
    expect(src.mirror).not.toHaveBeenCalled();
    expect(src.chain).toHaveBeenCalledWith({ beforeId: 9, createdBefore: null, last: null }, 20);
    expect(page).toEqual({ mirror: [], chain: [{ name: "x" }], nextCursor: { phase: "chain", beforeId: 5, createdBefore: null } });
  });

  it("uses the cursor's time when a later mirror page comes back empty", async () => {
    const src = sources([], [], null);
    await archivePage({ phase: "mirror", createdAt: "2026-12-19T00:00:00.000Z", id: 3 }, 20, src);
    expect(src.chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: new Date("2026-12-19T00:00:00Z"), last: null }, 20);
  });
});

describe("archivePage at the mirror→chain boundary (rows with keys: posts)", () => {
  type Keyed = Row & { author: string; permlink: string };
  const keyed = (id: number, iso: string, permlink: string): Keyed => ({ ...row(id, iso), author: "alice", permlink });

  /**
   * A list of posts split between a mirror (the newest) and the chain (all of them, newest first):
   * the chain source answers "older than `after`" by key or time, as SCOPE_KEYS_SQL does.
   */
  function world(mirrored: Keyed[], chain: Keyed[]) {
    const older = (after: ChainAfter) => {
      const at = after.last ? chain.findIndex(({ permlink }) => permlink === after.last?.permlink) : -1;
      return chain.filter(
        (item, index) => (at < 0 || index > at) && (after.createdBefore === null || item.created_at < after.createdBefore),
      );
    };
    return {
      mirror: async (after: { createdAt: Date; id: number } | null, limit: number) =>
        mirrored.filter((item) => !after || item.created_at < after.createdAt || (+item.created_at === +after.createdAt && item.id < after.id)).slice(0, limit),
      chain: async (after: ChainAfter, limit: number) => {
        const rest = older(after);
        const items = rest.slice(0, limit);
        const last = items.at(-1);
        return { items, next: rest.length > limit && last ? { beforeId: null, createdBefore: null, last: { author: last.author, permlink: last.permlink } } : null };
      },
    };
  }

  it("walks the whole list once: no duplicate and no gap where the mirror ends", async () => {
    const all = Array.from({ length: 12 }, (_, index) => keyed(100 - index, `2026-12-${String(20 - index).padStart(2, "0")}T00:00:00Z`, `p${index}`));
    const src = world(all.slice(0, 5), all);
    const seen: string[] = [];
    let cursor: Parameters<typeof archivePage>[0] = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page: Awaited<ReturnType<typeof archivePage<Keyed, Keyed>>> = await archivePage<Keyed, Keyed>(cursor, 3, src);
      seen.push(...[...page.mirror, ...page.chain].map(({ permlink }) => permlink));
      cursor = page.nextCursor && decodeArchiveCursor(encodeArchiveCursor(page.nextCursor));
      if (!cursor) break;
    }
    expect(seen).toEqual(all.map(({ permlink }) => permlink));
  });

  it("hands over with the oldest mirrored post's time and key", async () => {
    const src = world([keyed(5, "2026-12-20T10:00:00Z", "a"), keyed(4, "2026-12-20T09:00:00Z", "b")], []);
    const page = await archivePage(null, 2, src);
    expect(page.nextCursor).toEqual({ phase: "chain", beforeId: null, createdBefore: "2026-12-20T09:00:00.000Z", last: { author: "alice", permlink: "b" } });
  });

  it("without filling, a short first page is the mirror's alone, with a chain cursor (streamed next)", async () => {
    const chain = vi.fn(async () => ({ items: [], next: null }));
    const page = await archivePage(null, 20, { mirror: async () => [keyed(5, "2026-12-15T11:00:00Z", "one")], chain }, { fillFirstPage: false });
    expect(page.mirror).toHaveLength(1);
    expect(chain).not.toHaveBeenCalled();
    expect(page.nextCursor).toEqual({ phase: "chain", beforeId: null, createdBefore: "2026-12-15T11:00:00.000Z", last: { author: "alice", permlink: "one" } });
  });

  it("without filling, an empty first page still points at the chain from the top", async () => {
    const page = await archivePage(null, 20, { mirror: async () => [], chain: async () => ({ items: [], next: null }) }, { fillFirstPage: false });
    expect(page.nextCursor).toEqual({ phase: "chain", beforeId: null, createdBefore: null });
  });
});

describe("archivePage: the same item never twice at the seam", () => {
  type Keyed = Row & { author: string; permlink: string };
  const keyed = (id: number, iso: string, permlink: string): Keyed => ({ ...row(id, iso), author: "evertonwap", permlink });
  const newest = keyed(2, "2026-12-29T14:23:45Z", "brazil-uses-ai-above-the");
  const boundary = keyed(1, "2026-12-24T10:21:06Z", "natal-de-40-c-como");
  // hivemind's created_at for the same post is a block earlier than the mirror's (10:21:03):
  // a source bounded by time alone gives it back.
  const sameOnChain: Keyed = { ...boundary, id: 152159844, created_at: new Date("2026-12-24T10:21:03Z") };

  it("a short mirror page filled from a chain that returns the mirror's last item: shown once, from the mirror", async () => {
    const chain = vi.fn(async () => ({ items: [sameOnChain, keyed(152000000, "2026-12-01T00:00:00Z", "older")], next: null }));
    const page = await archivePage<Keyed, Keyed>(null, 20, { mirror: async () => [newest, boundary], chain });
    expect([...page.mirror, ...page.chain].map(({ permlink }) => permlink)).toEqual(["brazil-uses-ai-above-the", "natal-de-40-c-como", "older"]);
    // The chain is asked for what follows the boundary item's KEY (its id is the exclusive start).
    expect(chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: boundary.created_at, last: { author: "evertonwap", permlink: "natal-de-40-c-como" } }, 18);
  });

  it("a mirror page that ends exactly at the boundary item hands its key to the chain cursor", async () => {
    const page = await archivePage<Keyed, Keyed>(null, 2, { mirror: async () => [newest, boundary], chain: vi.fn() });
    expect(page.nextCursor).toEqual({
      phase: "chain",
      beforeId: null,
      createdBefore: "2026-12-24T10:21:06.000Z",
      last: { author: "evertonwap", permlink: "natal-de-40-c-como" },
    });
  });

  it("a short first page with a streamed continuation: the continuation starts after the boundary key", async () => {
    const chain = vi.fn(async () => ({ items: [], next: null }));
    const first = await archivePage<Keyed, Keyed>(null, 20, { mirror: async () => [newest, boundary], chain }, { fillFirstPage: false });
    expect(chain).not.toHaveBeenCalled();
    const cursor = first.nextCursor && decodeArchiveCursor(encodeArchiveCursor(first.nextCursor));
    await archivePage<Keyed, Keyed>(cursor, 20, { mirror: vi.fn(), chain });
    expect(chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: boundary.created_at, last: { author: "evertonwap", permlink: "natal-de-40-c-como" } }, 20);
  });
});

describe("archive cursor", () => {
  it("round-trips and rejects malformed input", () => {
    const cursor = { phase: "mirror", createdAt: "2026-12-20T09:00:00.000Z", id: 4 } as const;
    expect(decodeArchiveCursor(encodeArchiveCursor(cursor))).toEqual(cursor);
    expect(decodeArchiveCursor(encodeArchiveCursor({ phase: "chain", beforeId: null, createdBefore: null }))).toEqual({
      phase: "chain",
      beforeId: null,
      createdBefore: null,
    });
    for (const value of ["", "x", "eyJwaGFzZSI6Im5vcGUifQ", "a".repeat(700), null, undefined]) expect(decodeArchiveCursor(value)).toBeNull();
  });

  it("carries the last key, even the longest Hive allows, and tells chain cursors apart", () => {
    const chain = { phase: "chain", beforeId: 12, createdBefore: null, last: { author: "a".repeat(16), permlink: "p".repeat(256) } } as const;
    const encoded = encodeArchiveCursor(chain);
    expect(decodeArchiveCursor(encoded)).toEqual(chain);
    expect(isChainCursor(encoded)).toBe(true);
    expect(isChainCursor(encodeArchiveCursor({ phase: "mirror", createdAt: "2026-12-20T09:00:00.000Z", id: 4 }))).toBe(false);
    expect(isChainCursor("garbage")).toBe(false);
  });
});
