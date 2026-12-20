import { describe, expect, it } from "vitest";

import { MAX_LIKES_PER_TRANSACTION } from "./like";
import {
  applyViewerState,
  confirmLike,
  displayedLike,
  newLikeItem,
  rollBackLike,
  takeBatch,
  toggleLike,
  type LikeItemState,
} from "./like-queue";

const item = (count = 10, permlink = "post") => newLikeItem({ author: "bob", permlink }, count);

describe("like state transitions", () => {
  it("a tap fills the heart and adds one at once (optimistic), queued for broadcast", () => {
    const tapped = toggleLike(item());
    expect(displayedLike(tapped)).toEqual({ liked: true, count: 11 });
    expect(tapped.phase).toBe("queued");
  });

  it("a second tap before sending cancels out: nothing to broadcast", () => {
    const twice = toggleLike(toggleLike(item()));
    expect(displayedLike(twice)).toEqual({ liked: false, count: 10 });
    expect(twice.phase).toBe("idle");
    expect(takeBatch([twice]).batch).toEqual([]);
  });

  it("sends queued items as one batch of intents and ignores taps while sending", () => {
    const { batch, items } = takeBatch([toggleLike(item())]);
    expect(batch).toEqual([{ author: "bob", permlink: "post", action: "like" }]);
    expect(items[0].phase).toBe("sending");
    expect(toggleLike(items[0])).toBe(items[0]);
  });

  it("caps a batch at one transaction's worth; the rest wait for the next flush", () => {
    const queued = Array.from({ length: MAX_LIKES_PER_TRANSACTION + 2 }, (_, i) => toggleLike(item(0, `p${i}`)));
    const first = takeBatch(queued);
    expect(first.batch).toHaveLength(MAX_LIKES_PER_TRANSACTION);
    expect(takeBatch(first.items).batch).toHaveLength(2);
  });

  it("confirm keeps the new state as known; roll back restores the old one", () => {
    const sending = takeBatch([toggleLike(item())]).items[0];
    const confirmed = confirmLike(sending);
    expect(confirmed).toMatchObject({ known: { liked: true, count: 11 }, wish: null, phase: "idle" });

    const rolledBack = rollBackLike(sending);
    expect(displayedLike(rolledBack)).toEqual({ liked: false, count: 10 });
    expect(rolledBack.phase).toBe("idle");
  });

  it("unlike of a liked item removes one, never below zero", () => {
    const liked: LikeItemState = { ...item(0), known: { liked: true, count: 0 } };
    expect(displayedLike(toggleLike(liked))).toEqual({ liked: false, count: 0 });
  });

  it("the viewer state replaces the known state; a wish it reflects is dropped, one in flight kept", () => {
    const queued = toggleLike(item(10));
    expect(applyViewerState(queued, { liked: true, count: 12 })).toMatchObject({ wish: null, phase: "idle" });

    const sending = takeBatch([toggleLike(item(10))]).items[0];
    const loaded = applyViewerState(sending, { liked: false, count: 12 });
    expect(displayedLike(loaded)).toEqual({ liked: true, count: 13 });
    expect(loaded.phase).toBe("sending");
  });
});
