import { describe, expect, it, vi } from "vitest";

import { contentKey } from "@/domain/content/content";

import { createLikeStore } from "./like-store";

const sender = { account: "reader", signing: "wallet" as const };
const key = contentKey("alice", "post");

function store() {
  const created = createLikeStore({
    fetchStates: vi.fn(async () => ({})),
    broadcast: vi.fn(),
    onError: vi.fn(),
    schedule: () => undefined,
  });
  created.register({ author: "alice", permlink: "post" }, 3);
  return created;
}

describe("like store: taps and like-only", () => {
  it("counts the reader's presses, together with the press's state", () => {
    const likes = store();
    expect(likes.taps(key)).toBe(0);
    likes.toggle(key, sender);
    expect(likes.taps(key)).toBe(1);
    likes.toggle(key, sender);
    expect(likes.taps(key)).toBe(2);
  });

  it("like() only ever likes: a second double tap changes nothing", () => {
    const likes = store();
    likes.like(key, sender);
    expect(likes.taps(key)).toBe(1);
    likes.like(key, sender);
    expect(likes.taps(key)).toBe(1);
    likes.toggle(key, sender);
    likes.like(key, sender);
    expect(likes.taps(key)).toBe(3);
  });
});
