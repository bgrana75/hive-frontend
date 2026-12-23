/**
 * Hive API answers as a node sends them (shapes from real `bridge.get_post` / `get_discussion`
 * answers on api.hive.blog, 2026-12-23), for tests of the HafSQL → Hive API fallback.
 */

type Raw = Record<string, unknown>;

/** A bridge post. A root post has no parent fields; pass them for a reply. */
export function rawBridgePost(overrides: Raw = {}): Raw {
  return {
    url: "/hive-105017/@aafeng/macbook",
    body: "Some words here.",
    depth: 0,
    stats: { gray: false, hide: false, flag_weight: 0.0, total_votes: 112 },
    title: "Finally a MacBook",
    author: "aafeng",
    payout: 7.896,
    created: "2026-12-20T09:09:00",
    reblogs: 1,
    replies: [],
    updated: "2026-12-20T09:09:00",
    category: "hive-105017",
    children: 0,
    permlink: "macbook",
    community: "hive-105017",
    payout_at: "2026-12-27T09:09:00",
    blacklists: [],
    is_paidout: false,
    author_role: "guest",
    net_rshares: 150316160503977,
    percent_hbd: 0,
    active_votes: [{ voter: "abit", rshares: 28294607541274 }],
    author_title: "",
    beneficiaries: [],
    json_metadata: { app: "hiveblog/0.1", tags: ["cn", "work"], image: ["https://images.hive.blog/a.png"], format: "markdown" },
    community_title: "HIVE CN",
    author_reputation: 77.42,
    author_payout_value: "0.000 HBD",
    max_accepted_payout: "1000000.000 HBD",
    curator_payout_value: "0.000 HBD",
    pending_payout_value: "7.896 HBD",
    ...overrides,
  };
}

/** A reply in that post's thread. */
export function rawBridgeReply(author: string, permlink: string, parent: { author: string; permlink: string }, overrides: Raw = {}): Raw {
  return rawBridgePost({
    url: `/hive-105017/@aafeng/macbook#@${author}/${permlink}`,
    author,
    permlink,
    parent_author: parent.author,
    parent_permlink: parent.permlink,
    title: "",
    body: `Reply by ${author}`,
    depth: 1,
    payout: 0,
    pending_payout_value: "0.000 HBD",
    net_rshares: 0,
    json_metadata: { app: "hiveblog/0.1" },
    ...overrides,
  });
}

/** A JSON-RPC error a node sends for an unknown key. */
export const UNKNOWN_POST_MESSAGE = "Assert Exception:Post aafeng/nonexistent does not exist";
