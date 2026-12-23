import { describe, expect, it, vi } from "vitest";

import { authorPage, decodeAuthorCursor, encodeAuthorCursor, type AuthorPageSources } from "./content";

/** The one pagination of a profile tab over the mirror, then the chain. */

type Row = { id: number; created_at: Date };
const row = (id: number, iso: string): Row => ({ id, created_at: new Date(iso) });

function sources(mirrorRows: Row[], chainItems: string[] = [], nextBeforeId: number | null = null) {
  const mirror = vi.fn<AuthorPageSources<Row, string>["mirror"]>(async (_after, limit) => mirrorRows.slice(0, limit));
  const chain = vi.fn<AuthorPageSources<Row, string>["chain"]>(async (_after, limit) => ({ items: chainItems.slice(0, limit), nextBeforeId }));
  return { mirror, chain };
}

describe("authorPage", () => {
  it("serves a full mirror page with a mirror cursor when there is more", async () => {
    const src = sources([row(5, "2026-12-20T10:00:00Z"), row(4, "2026-12-20T09:00:00Z"), row(3, "2026-12-20T08:00:00Z")]);
    const page = await authorPage(null, 2, src);
    expect(page.mirror.map(({ id }) => id)).toEqual([5, 4]);
    expect(page.chain).toEqual([]);
    expect(page.nextCursor).toEqual({ phase: "mirror", createdAt: "2026-12-20T09:00:00.000Z", id: 4 });
    expect(src.mirror).toHaveBeenCalledWith(null, 3);
    expect(src.chain).not.toHaveBeenCalled();
  });

  it("continues on the chain below the last mirrored item when the mirror ends exactly at a page", async () => {
    const src = sources([row(5, "2026-12-20T10:00:00Z"), row(4, "2026-12-20T09:00:00Z")]);
    const page = await authorPage(null, 2, src);
    expect(page.nextCursor).toEqual({ phase: "chain", beforeId: null, createdBefore: "2026-12-20T09:00:00.000Z" });
    expect(src.chain).not.toHaveBeenCalled();
  });

  it("fills a short mirror page from the chain with what is older", async () => {
    const src = sources([row(5, "2026-12-20T10:00:00Z")], ["a", "b", "c"], 77);
    const page = await authorPage(null, 3, src);
    expect(page.mirror).toHaveLength(1);
    expect(page.chain).toEqual(["a", "b"]);
    expect(src.chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: new Date("2026-12-20T10:00:00Z") }, 2);
    expect(page.nextCursor).toEqual({ phase: "chain", beforeId: 77, createdBefore: null });
  });

  it("gives a quiet author a first page from the chain, and ends when the chain does", async () => {
    const src = sources([], ["a"], null);
    const page = await authorPage(null, 20, src);
    expect(page.chain).toEqual(["a"]);
    expect(src.chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: null }, 20);
    expect(page.nextCursor).toBeNull();
  });

  it("reads only the chain on a chain cursor", async () => {
    const src = sources([row(1, "2026-12-20T10:00:00Z")], ["x"], 5);
    const page = await authorPage({ phase: "chain", beforeId: 9, createdBefore: null }, 20, src);
    expect(src.mirror).not.toHaveBeenCalled();
    expect(src.chain).toHaveBeenCalledWith({ beforeId: 9, createdBefore: null }, 20);
    expect(page).toEqual({ mirror: [], chain: ["x"], nextCursor: { phase: "chain", beforeId: 5, createdBefore: null } });
  });

  it("uses the cursor's time when a later mirror page comes back empty", async () => {
    const src = sources([], [], null);
    await authorPage({ phase: "mirror", createdAt: "2026-12-19T00:00:00.000Z", id: 3 }, 20, src);
    expect(src.chain).toHaveBeenCalledWith({ beforeId: null, createdBefore: new Date("2026-12-19T00:00:00Z") }, 20);
  });
});

describe("author cursor", () => {
  it("round-trips and rejects malformed input", () => {
    const cursor = { phase: "mirror", createdAt: "2026-12-20T09:00:00.000Z", id: 4 } as const;
    expect(decodeAuthorCursor(encodeAuthorCursor(cursor))).toEqual(cursor);
    expect(decodeAuthorCursor(encodeAuthorCursor({ phase: "chain", beforeId: null, createdBefore: null }))).toEqual({
      phase: "chain",
      beforeId: null,
      createdBefore: null,
    });
    for (const value of ["", "x", "eyJwaGFzZSI6Im5vcGUifQ", "a".repeat(500), null, undefined]) expect(decodeAuthorCursor(value)).toBeNull();
  });
});
