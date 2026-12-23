import { describe, expect, it } from "vitest";

import { compareOpIds } from "@/domain/like/like";

import { blocksBefore, chainOperationId, harvestBlocks, type ChainBlock, type ChainOperation } from "./chain-blocks";
import { toChainBlock } from "./chain-blocks.data";

const comment = (author: string, permlink: string, parentAuthor = "", position = 0): ChainOperation => ({ type: "comment", position, author, permlink, parentAuthor });
const remove = (author: string, permlink: string, position = 0): ChainOperation => ({ type: "delete", position, author, permlink });
const like = (account: string, position: number): ChainOperation => ({
  type: "custom_json",
  position,
  id: "like",
  requiredPostingAuths: [account],
  json: JSON.stringify(["like", { account, author: "alice", permlink: "post" }]),
});
const block = (num: number, operations: ChainOperation[]): ChainBlock => ({ num, timestamp: new Date("2026-12-23T16:00:00Z"), operations });

describe("harvestBlocks", () => {
  it("keeps root posts and snaps, drops replies and the containers' own posts", () => {
    const { content } = harvestBlocks([
      block(10, [
        comment("alice", "post"),
        comment("jadung", "re-peaksnaps-1", "peak.snaps"),
        comment("bob", "re-post", "alice"),
        comment("peak.snaps", "snap-container-1"),
      ]),
    ]);
    expect([...content.keys()]).toEqual(["alice/post", "jadung/re-peaksnaps-1"]);
  });

  it("the last operation wins: written then deleted is deleted, and the other way round", () => {
    const { content } = harvestBlocks([
      block(10, [comment("alice", "a"), remove("bob", "b")]),
      block(11, [remove("alice", "a"), comment("bob", "b")]),
    ]);
    expect(content.get("alice/a")).toMatchObject({ last: "delete", firstBlock: 10, lastBlock: 11 });
    expect(content.get("bob/b")).toMatchObject({ last: "write", firstBlock: 10, lastBlock: 11 });
  });

  it("a delete is kept without knowing the parent (writing it touches only mirrored rows)", () => {
    expect(harvestBlocks([block(10, [remove("carol", "reply")])]).content.get("carol/reply")?.last).toBe("delete");
  });

  it("likes: only the `like` id, with ids in chain order", () => {
    const other: ChainOperation = { type: "custom_json", position: 2, id: "follow", requiredPostingAuths: ["x"], json: "[]" };
    const { likes } = harvestBlocks([block(10, [like("bob", 5), other]), block(11, [like("carol", 0)])]);
    expect(likes.map(({ requiredPostingAuths }) => requiredPostingAuths)).toEqual([["bob"], ["carol"]]);
    expect(compareOpIds(likes[0].id, likes[1].id)).toBe(-1);
    expect(likes[0]).toMatchObject({ block: 10 });
  });
});

describe("harvestBlocks reblogs", () => {
  it("custom_json under the follow and reblog ids goes to reblogs (parsed later); likes stay apart", () => {
    const follow: ChainOperation = { type: "custom_json", position: 1, id: "follow", requiredPostingAuths: ["bob"], json: '["reblog",{}]' };
    const reblog: ChainOperation = { type: "custom_json", position: 2, id: "reblog", requiredPostingAuths: ["bob"], json: '["reblog",{}]' };
    const other: ChainOperation = { type: "custom_json", position: 3, id: "community", requiredPostingAuths: ["bob"], json: "[]" };
    const { likes, reblogs } = harvestBlocks([block(10, [like("carol", 0), follow, reblog, other])]);
    expect(likes).toHaveLength(1);
    expect(reblogs.map(({ id }) => id)).toEqual([chainOperationId(10, 1), chainOperationId(10, 2)]);
  });
});

describe("chainOperationId", () => {
  it("HAF's layout: block << 32 | position << 8 | 18", () => {
    expect(chainOperationId(1, 0)).toBe(String(2 ** 32 + 18));
    expect(compareOpIds(chainOperationId(10, 3), chainOperationId(10, 4))).toBe(-1);
    expect(compareOpIds(chainOperationId(10, 255), chainOperationId(11, 0))).toBe(-1);
  });
});

describe("blocksBefore", () => {
  it("cuts the range before a block", () => {
    expect(blocksBefore([block(10, []), block(11, []), block(12, [])], 12).map(({ num }) => num)).toEqual([10, 11]);
  });
});

describe("toChainBlock (block_api answer)", () => {
  it("reads the number from the id, keeps comment, delete and custom_json, and counts every operation's position", () => {
    const parsed = toChainBlock({
      block_id: "06b8e055dcc38f45535cff37f1dea1e3df3f5fa4",
      timestamp: new Date("2026-12-23T15:56:15Z"),
      transactions: [
        { operations: [{ type: "vote_operation", value: { voter: "x" } }, { type: "comment_operation", value: { author: "a", permlink: "p", parent_author: "", title: "", body: "" } }] },
        { operations: [{ type: "custom_json_operation", value: { id: "like", required_auths: [], required_posting_auths: ["b"], json: "[]" } }] },
        { operations: [{ type: "delete_comment_operation", value: { author: "a", permlink: "p" } }] },
      ],
    });
    expect(parsed.num).toBe(0x06b8e055);
    expect(parsed.operations).toEqual([
      { type: "comment", position: 1, author: "a", permlink: "p", parentAuthor: "" },
      { type: "custom_json", position: 2, id: "like", requiredPostingAuths: ["b"], json: "[]" },
      { type: "delete", position: 3, author: "a", permlink: "p" },
    ]);
  });
});
