import { describe, expect, it } from "vitest";

import { createListMemory, isStaleList, LIST_MEMORY, listId, PUBLIC_LIST, type ListStorage } from "./list-memory";

/** An in-memory Storage, optionally with a quota in characters. */
function fakeStorage(quota = Infinity): ListStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      const used = [...map.entries()].reduce((sum, [k, v]) => sum + (k === key ? 0 : k.length + v.length), 0);
      if (used + key.length + value.length > quota) throw new DOMException("full", "QuotaExceededError");
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

const clock = (start = 1_000_000) => {
  let time = start;
  return { now: () => time, advance: (ms: number) => (time += ms) };
};

describe("isStaleList", () => {
  it("is stale once its first page is older than maxAgeMs", () => {
    expect(isStaleList(0, LIST_MEMORY.maxAgeMs)).toBe(false);
    expect(isStaleList(0, LIST_MEMORY.maxAgeMs + 1)).toBe(true);
  });
});

describe("listId", () => {
  it("separates history entries, viewers and lists", () => {
    const ids = new Set([
      listId("e1", PUBLIC_LIST, "posts:hot:all"),
      listId("e2", PUBLIC_LIST, "posts:hot:all"),
      listId("e1", PUBLIC_LIST, "posts:new:all"),
      listId("e1", "alice", "posts:following:all"),
      listId("e1", "bob", "posts:following:all"),
      listId("e1", null, "posts:following:all"),
    ]);
    expect(ids.size).toBe(6);
  });
});

describe("createListMemory", () => {
  it("gives back what was written for the same id, with the scroll position, and the same object while unchanged", () => {
    const memory = createListMemory(fakeStorage());
    const id = listId("e1", PUBLIC_LIST, "posts:hot:all");
    memory.write(id, [{ posts: [1, 2] }, { posts: [3] }], 2, { y: 1234.6, anchor: null }, 0);
    const first = memory.read<{ posts: number[] }[]>(id);
    expect(first?.value).toEqual([{ posts: [1, 2] }, { posts: [3] }]);
    expect(first?.scroll).toEqual({ y: 1235, anchor: null });
    expect(memory.read(id)).toBe(first);
    expect(memory.read(listId("e2", PUBLIC_LIST, "posts:hot:all"))).toBeNull();
  });

  it("keeps the item at the top of the screen with the scroll position", () => {
    const memory = createListMemory(fakeStorage());
    const id = listId("e1", PUBLIC_LIST, "snaps");
    memory.write(id, ["page"], 1, { y: 900, anchor: { index: 7, offset: -12.4 } }, 0);
    expect(memory.read(id)?.scroll).toEqual({ y: 900, anchor: { index: 7, offset: -12 } });
  });

  it("never gives one account's list to another or to a logged-out reader", () => {
    const memory = createListMemory(fakeStorage());
    memory.write(listId("e1", "alice", "saved"), ["alice's"], 1, { y: 0, anchor: null }, 0);
    expect(memory.read(listId("e1", "bob", "saved"))).toBeNull();
    expect(memory.read(listId("e1", null, "saved"))).toBeNull();
    expect(memory.read(listId("e1", "alice", "saved"))?.value).toEqual(["alice's"]);
  });

  it("keeps a list keepMs after it was left, with the time its first page came", () => {
    const time = clock();
    const memory = createListMemory(fakeStorage(), time.now);
    const id = listId("e1", PUBLIC_LIST, "snaps");
    memory.write(id, ["page"], 1, { y: 0, anchor: null }, time.now() - 5_000);
    expect(memory.read(id)?.loadedAt).toBe(time.now() - 5_000);
    time.advance(LIST_MEMORY.keepMs - 1);
    expect(memory.read(id)).not.toBeNull();
    time.advance(2);
    expect(memory.read(id)).toBeNull();
  });

  it("forgets one list, or every list of a history entry (a reload of that entry)", () => {
    const memory = createListMemory(fakeStorage());
    const here = listId("e1", PUBLIC_LIST, "posts:hot:all");
    const mine = listId("e1", "alice", "posts:following:all");
    const elsewhere = listId("e2", PUBLIC_LIST, "posts:hot:all");
    const prefixTwin = listId("e10", PUBLIC_LIST, "posts:hot:all");
    for (const id of [here, mine, elsewhere, prefixTwin]) memory.write(id, ["page"], 1, { y: 0, anchor: null }, 0);
    memory.forget(elsewhere);
    expect(memory.read(elsewhere)).toBeNull();
    memory.forgetEntry("e1");
    expect(memory.read(here)).toBeNull();
    expect(memory.read(mine)).toBeNull();
    expect(memory.read(prefixTwin)).not.toBeNull();
  });

  it("keeps at most maxLists lists, dropping the least recently saved", () => {
    const time = clock();
    const storage = fakeStorage();
    const memory = createListMemory(storage, time.now);
    const ids = Array.from({ length: LIST_MEMORY.maxLists + 2 }, (_, index) => listId(`e${index}`, PUBLIC_LIST, "posts:hot:all"));
    for (const id of ids) {
      memory.write(id, ["page"], 1, { y: 0, anchor: null }, 0);
      time.advance(1000);
    }
    expect(memory.read(ids[0])).toBeNull();
    expect(memory.read(ids[1])).toBeNull();
    expect(memory.read(ids.at(-1)!)).not.toBeNull();
    expect([...storage.map.keys()].filter((key) => key.includes("|*|"))).toHaveLength(LIST_MEMORY.maxLists);
  });

  it("does not remember a list with too many pages or too large, and forgets its older copy", () => {
    const memory = createListMemory(fakeStorage());
    const id = listId("e1", PUBLIC_LIST, "posts:new:all");
    memory.write(id, ["small"], 1, { y: 0, anchor: null }, 0);
    memory.write(id, ["many"], LIST_MEMORY.maxPages + 1, { y: 0, anchor: null }, 0);
    expect(memory.read(id)).toBeNull();
    memory.write(id, ["small"], 1, { y: 0, anchor: null }, 0);
    memory.write(id, ["x".repeat(LIST_MEMORY.maxChars)], 1, { y: 0, anchor: null }, 0);
    expect(memory.read(id)).toBeNull();
  });

  it("over the storage quota keeps only the newest list, and never throws", () => {
    const storage = fakeStorage(400);
    const memory = createListMemory(storage);
    const a = listId("e1", PUBLIC_LIST, "a");
    const b = listId("e2", PUBLIC_LIST, "b");
    memory.write(a, ["x".repeat(150)], 1, { y: 0, anchor: null }, 0);
    memory.write(b, ["y".repeat(150)], 1, { y: 0, anchor: null }, 0);
    expect(memory.read(a)).toBeNull();
    expect(memory.read(b)).not.toBeNull();
    expect(() => memory.write(b, ["z".repeat(1000)], 1, { y: 0, anchor: null }, 0)).not.toThrow();
    expect(memory.read(b)).toBeNull();
  });

  it("reports a card's first sighting once per history entry and viewer", () => {
    const memory = createListMemory(fakeStorage());
    expect(memory.firstSighting("e1", "alice", "erikah/p-1")).toBe(true);
    expect(memory.firstSighting("e1", "alice", "erikah/p-1")).toBe(false);
    expect(memory.firstSighting("e2", "alice", "erikah/p-1")).toBe(true);
    expect(memory.firstSighting("e1", "bob", "erikah/p-1")).toBe(true);
  });

  it("keeps sightings for a bounded number of history entries", () => {
    const time = clock();
    const storage = fakeStorage();
    const memory = createListMemory(storage, time.now);
    for (let index = 0; index < LIST_MEMORY.maxSeenEntries + 5; index++) {
      memory.firstSighting(`e${index}`, "alice", "erikah/p-1");
      time.advance(10);
    }
    expect([...storage.map.keys()].filter((key) => key.includes(":seen:"))).toHaveLength(LIST_MEMORY.maxSeenEntries);
    // The oldest entry was dropped, so its card counts again there; the newest still remembers it.
    expect(memory.firstSighting(`e${LIST_MEMORY.maxSeenEntries + 4}`, "alice", "erikah/p-1")).toBe(false);
    expect(memory.firstSighting("e0", "alice", "erikah/p-1")).toBe(true);
  });

  it("clear() forgets every list and sighting, and leaves other keys alone", () => {
    const storage = fakeStorage();
    storage.setItem("pending-post", "keep me");
    const memory = createListMemory(storage);
    const id = listId("e1", "alice", "notifications:all");
    memory.write(id, ["page"], 1, { y: 0, anchor: null }, 0);
    memory.firstSighting("e1", "alice", "erikah/p-1");
    memory.clear();
    expect(memory.read(id)).toBeNull();
    expect(memory.firstSighting("e1", "alice", "erikah/p-1")).toBe(true);
    expect(storage.getItem("pending-post")).toBe("keep me");
  });

  it("without storage remembers nothing and counts every sighting", () => {
    const memory = createListMemory(null);
    memory.write("x", ["page"], 1, { y: 0, anchor: null }, 0);
    expect(memory.read("x")).toBeNull();
    expect(memory.firstSighting("e1", "alice", "k")).toBe(true);
  });
});
