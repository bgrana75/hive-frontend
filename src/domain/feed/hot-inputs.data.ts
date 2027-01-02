import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { reputationScore } from "@/domain/user/user";

import { countedReaderSql } from "./counted-reader.data";
import type { CapKey, HotInputs } from "./feed";
import type { DiscoveryFacts } from "./for-you";

/**
 * The ranking inputs of a mirrored post or snap (`content c`), as SQL columns, and the ONE place
 * their row becomes HotInputs. Read by Hot (post.data.ts) and by search ranking (src/domain/search),
 * so both score the same facts. Likes leave out self-likes (LIKES_SPEC §7) and likes by accounts
 * that were not counted readers when they liked (COUNTED_READER, feed.ts): this is Hot's quality
 * input, never the like count shown on the card. Reply stats not
 * measured yet (null, before the first refresh by current code) fall back to the legacy
 * `human_replier_count`. No bodies: small rows.
 */
export const HOT_INPUT_COLUMNS = Prisma.sql`c.id, c.author, c.community, c.created_at,
  COALESCE(c.human_repliers, c.human_replier_count) AS human_repliers,
  c.engaged_repliers, c.human_replies, c.one_liner_replies, c.series_count, c.template_count,
  c.tags[1:5] AS tags,
  EXISTS (SELECT 1 FROM automated_account a WHERE a.account = c.author) AS automated_author,
  (SELECT count(*) FROM "like" k
    WHERE k.author = c.author AND k.permlink = c.permlink AND k.account <> c.author
      AND ${countedReaderSql(Prisma.sql`k.account`, Prisma.sql`k.liked_at`)}) AS likes`;

/**
 * What For you's discovery path reads beyond Hot's inputs (`DiscoveryFacts`, for-you.ts), with
 * DISCOVERY_JOINS after the FROM: the post's length, its author's reputation and account age
 * (`account_age`, by primary key), its stored words (`content_term`) and its anonymous reading counts
 * (`post_read_stats`), each by primary key. Used by the posts feeds' candidate snapshot only; Hot
 * reads the columns and ignores them.
 */
export const DISCOVERY_COLUMNS = Prisma.sql`c.word_count, c.image_count,
  aa.reputation::text AS author_reputation, aa.created_at AS author_created_at,
  ct.terms AS terms, rs.readers, rs.opens, rs.completion_sum`;

export const DISCOVERY_JOINS = Prisma.sql`LEFT JOIN account_age aa ON aa.account = c.author
  LEFT JOIN content_term ct ON ct.content_id = c.id
  LEFT JOIN post_read_stats rs ON rs.content_id = c.id`;

/** The DISCOVERY_COLUMNS of a row. */
export interface DiscoveryRow {
  word_count: number | null;
  image_count: number | null;
  author_reputation: string | null;
  author_created_at: Date | null;
  terms: string[] | null;
  readers: number | null;
  opens: number | null;
  completion_sum: number | null;
}

export function toDiscoveryFacts(row: DiscoveryRow): DiscoveryFacts {
  return {
    wordCount: row.word_count,
    imageCount: row.image_count,
    authorReputation: row.author_reputation === null ? null : reputationScore(row.author_reputation),
    authorCreatedAt: row.author_created_at,
    terms: row.terms ?? [],
    readers: row.readers ?? 0,
    opens: row.opens ?? 0,
    completionSum: row.completion_sum ?? 0,
  };
}

export interface HotInputRow {
  id: number;
  author: string;
  community: string | null;
  created_at: Date;
  human_repliers: number;
  engaged_repliers: number | null;
  human_replies: number | null;
  one_liner_replies: number | null;
  series_count: number | null;
  template_count: number | null;
  automated_author: boolean;
  likes: bigint;
  tags: string[] | null;
}

/**
 * A ranked item: its inputs, what the caps count it against, its id and its first five tags (For you
 * matches them against the viewer's interests; Hot and search ignore them).
 */
export type HotCandidate = HotInputs & CapKey & { id: number; tags: string[] } & Partial<DiscoveryFacts>;

export function toHotCandidate(row: HotInputRow): HotCandidate {
  return {
    id: row.id,
    author: row.author,
    community: row.community,
    createdAt: row.created_at,
    likes: Number(row.likes),
    humanRepliers: row.human_repliers,
    engagedRepliers: row.engaged_repliers,
    humanReplies: row.human_replies,
    oneLinerReplies: row.one_liner_replies,
    seriesCount: row.series_count,
    templateCount: row.template_count,
    automatedAuthor: row.automated_author,
    tags: row.tags ?? [],
  };
}
