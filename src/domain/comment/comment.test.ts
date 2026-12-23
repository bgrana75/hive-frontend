import { describe, expect, it } from "vitest";

import { toUserRef } from "@/domain/user/user";

import {
  buildCommentTree,
  pageOfThreads,
  parseCommentSort,
  sortCommentTree,
  type Comment,
  type CommentNode,
} from "./comment";

const ROOT = "op/post";

function comment(author: string, permlink: string, parentKey: string, extra: Partial<Comment> = {}): Comment {
  return {
    key: `${author}/${permlink}`,
    parentKey,
    author: toUserRef(author),
    permlink,
    url: `/@${author}/${permlink}`,
    bodyHtml: "<p>hi</p>",
    createdAt: "2026-12-19T10:00:00.000Z",
    editedAt: null,
    depth: 1,
    replyCount: 0,
    likeCount: 0,
    payout: { amount: "$0.00", paidOut: false, milliHbd: 0 },
    visibility: { hidden: false, reasons: [] },
    automated: false,
    canDelete: false,
    ...extra,
  };
}

const keys = (nodes: readonly CommentNode[]): string[] => nodes.map(({ key }) => key);

describe("parseCommentSort", () => {
  it("accepts known sorts and defaults the rest to top", () => {
    expect(parseCommentSort("new")).toBe("new");
    expect(parseCommentSort("old")).toBe("old");
    expect(parseCommentSort("best")).toBe("top");
    expect(parseCommentSort(undefined)).toBe("top");
    expect(parseCommentSort(["new"])).toBe("top");
  });
});

describe("buildCommentTree", () => {
  it("nests replies under their parents, in any input order", () => {
    const { roots, orphans } = buildCommentTree(
      [comment("c", "3", "b/2"), comment("a", "1", ROOT), comment("b", "2", "a/1")],
      ROOT,
    );
    expect(orphans).toBe(0);
    expect(keys(roots)).toEqual(["a/1"]);
    expect(keys(roots[0].children)).toEqual(["b/2"]);
    expect(keys(roots[0].children[0].children)).toEqual(["c/3"]);
  });

  it("drops orphans and everything under them, and counts them", () => {
    const { roots, orphans } = buildCommentTree(
      [comment("a", "1", ROOT), comment("x", "9", "gone/0"), comment("y", "8", "x/9")],
      ROOT,
    );
    expect(keys(roots)).toEqual(["a/1"]);
    expect(orphans).toBe(2);
  });

  it("survives a cycle in bad data", () => {
    const { roots, orphans } = buildCommentTree([comment("a", "1", "b/2"), comment("b", "2", "a/1")], ROOT);
    expect(roots).toEqual([]);
    expect(orphans).toBe(2);
  });

  it("counts human replies: not the comment's own author, not automated accounts, at every depth", () => {
    const { roots } = buildCommentTree(
      [
        comment("a", "1", ROOT),
        comment("b", "2", "a/1"),
        comment("a", "3", "b/2"), // a replying in their own subthread still counts under b
        comment("a", "4", "a/1"), // a's reply to themselves does not count under a/1
        comment("bot", "5", "a/1", { automated: true }),
      ],
      ROOT,
    );
    expect(roots[0].humanReplies).toBe(2); // b/2 and, under it, a/3
    expect(roots[0].children.find(({ key }) => key === "b/2")?.humanReplies).toBe(1);
  });
});

describe("sortCommentTree", () => {
  const tree = () =>
    buildCommentTree(
      [
        comment("early", "1", ROOT, { createdAt: "2026-12-19T08:00:00.000Z" }),
        comment("late", "2", ROOT, { createdAt: "2026-12-19T12:00:00.000Z" }),
        comment("busy", "3", ROOT, { createdAt: "2026-12-19T10:00:00.000Z" }),
        comment("r1", "a", "busy/3"),
        comment("r2", "b", "busy/3"),
        comment("bot", "4", ROOT, { automated: true, createdAt: "2026-12-19T13:00:00.000Z" }),
        comment("grey", "5", ROOT, {
          createdAt: "2026-12-19T13:30:00.000Z",
          visibility: { hidden: true, reasons: ["lowReputation"] },
        }),
      ],
      ROOT,
    ).roots;

  it("top puts the most human discussion first, then the oldest", () => {
    expect(keys(sortCommentTree(tree(), "top"))).toEqual(["busy/3", "early/1", "late/2", "grey/5", "bot/4"]);
  });

  it("new and old order by time, with hidden and automated comments always last", () => {
    expect(keys(sortCommentTree(tree(), "new"))).toEqual(["late/2", "busy/3", "early/1", "grey/5", "bot/4"]);
    expect(keys(sortCommentTree(tree(), "old"))).toEqual(["early/1", "busy/3", "late/2", "grey/5", "bot/4"]);
  });

  it("does not let votes or payout rank anything", () => {
    const rich = comment("rich", "1", ROOT, { likeCount: 999, createdAt: "2026-12-19T12:00:00.000Z" });
    const plain = comment("plain", "2", ROOT, { createdAt: "2026-12-19T09:00:00.000Z" });
    expect(keys(sortCommentTree(buildCommentTree([rich, plain], ROOT).roots, "top"))).toEqual(["plain/2", "rich/1"]);
  });
});

describe("pageOfThreads", () => {
  /** A chain a/0 → a/1 → … → a/(n-1) under the root, each reply counting all below it. */
  const chain = (n: number) =>
    buildCommentTree(
      Array.from({ length: n }, (_, i) =>
        comment("a", String(i), i === 0 ? ROOT : `a/${i - 1}`, { depth: i + 1, replyCount: n - 1 - i }),
      ),
      ROOT,
    ).roots;

  it("cuts at the depth limit and counts what is behind 'continue this thread'", () => {
    const { threads } = pageOfThreads(chain(10), { offset: 0, threads: 20, budget: 100, threadBudget: 100, maxDepth: 3 });
    const third = threads[0].children[0].children[0];
    expect(third.key).toBe("a/2");
    expect(third.children).toEqual([]);
    expect(third.moreReplies).toBe(7);
    expect(threads[0].moreReplies).toBe(0);
  });

  it("counts replies on chain that were never loaded", () => {
    const { roots } = buildCommentTree([comment("a", "1", ROOT, { replyCount: 5 })], ROOT);
    expect(pageOfThreads(roots, { offset: 0, threads: 20, budget: 100, threadBudget: 100, maxDepth: 6 }).threads[0].moreReplies).toBe(5);
  });

  it("pages top-level comments by count and by node budget, always moving on", () => {
    const flat = buildCommentTree(
      Array.from({ length: 5 }, (_, i) => comment("t", String(i), ROOT)),
      ROOT,
    ).roots;
    const first = pageOfThreads(flat, { offset: 0, threads: 2, budget: 100, threadBudget: 100, maxDepth: 6 });
    expect(keys(first.threads)).toEqual(["t/0", "t/1"]);
    expect(first.nextOffset).toBe(2);
    const last = pageOfThreads(flat, { offset: 4, threads: 2, budget: 100, threadBudget: 100, maxDepth: 6 });
    expect(last.nextOffset).toBeNull();

    const big = pageOfThreads(chain(50), { offset: 0, threads: 20, budget: 1, threadBudget: 100, maxDepth: 60 });
    expect(big.threads).toHaveLength(1);
    expect(big.threads[0].children).toEqual([]);
    expect(big.threads[0].moreReplies).toBe(49);
  });

  it("caps each thread, so one huge discussion leaves room for the others", () => {
    const { roots } = buildCommentTree(
      [
        comment("big", "0", ROOT),
        ...Array.from({ length: 30 }, (_, i) => comment("r", String(i), "big/0")),
        comment("small", "1", ROOT),
      ],
      ROOT,
    );
    const { threads } = pageOfThreads(roots, { offset: 0, threads: 20, budget: 15, threadBudget: 10, maxDepth: 6 });
    expect(keys(threads)).toEqual(["big/0", "small/1"]);
    expect(threads[0].children).toHaveLength(9);
    expect(threads[0].moreReplies).toBe(21);
  });
});
