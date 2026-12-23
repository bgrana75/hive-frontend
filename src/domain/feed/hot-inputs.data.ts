import "server-only";

import { Prisma } from "@/generated/prisma/client";

import type { CapKey, HotInputs } from "./feed";

/**
 * The ranking inputs of a mirrored post or snap (`content c`), as SQL columns, and the ONE place
 * their row becomes HotInputs. Read by Hot (post.data.ts) and by search ranking (src/domain/search),
 * so both score the same facts. Likes leave out self-likes (LIKES_SPEC §7). Reply stats not
 * measured yet (null, before the first refresh by current code) fall back to the legacy
 * `human_replier_count`. No bodies: small rows.
 */
export const HOT_INPUT_COLUMNS = Prisma.sql`c.id, c.author, c.community, c.created_at,
  COALESCE(c.human_repliers, c.human_replier_count) AS human_repliers,
  c.engaged_repliers, c.human_replies, c.one_liner_replies, c.series_count, c.template_count,
  c.tags[1:5] AS tags,
  EXISTS (SELECT 1 FROM automated_account a WHERE a.account = c.author) AS automated_author,
  (SELECT count(*) FROM "like" k
    WHERE k.author = c.author AND k.permlink = c.permlink AND k.account <> c.author) AS likes`;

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
export type HotCandidate = HotInputs & CapKey & { id: number; tags: string[] };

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
