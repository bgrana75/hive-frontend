import "server-only";

import { moderationOf } from "./content";

/**
 * Moderation facts from hivemind, as SQL fragments and their mapping: the one copy shared by the
 * content mirror's refresh (content.data.ts), the post page's fallback lookup and comment threads
 * (comment.data.ts). Kept in its own module so those two DAL files do not import each other.
 * See docs/HAFSQL_NOTES.md §11 for what each fact means.
 */

/**
 * SQL joining hivemind's post flags (`hp`) and the author's community role (`hr`) to a comment row,
 * through hivemind's unique indexes (hive_permlink_data.permlink, hive_posts (author_id,
 * permlink_id, counter_deleted), hive_roles (community_id, account_id)). `comment` is the alias of a
 * row with `permlink`, `account` the alias of the author's hive_accounts (or _view) row. The one
 * copy of these joins: the refresh, the post fallback and the comment tree all use it.
 */
export const hivemindPostJoins = (comment: string, account: string) => `
  LEFT JOIN hivemind_app.hive_permlink_data pd ON pd.permlink = ${comment}.permlink
  LEFT JOIN hivemind_app.hive_posts hp
    ON hp.author_id = ${account}.id AND hp.permlink_id = pd.id AND hp.counter_deleted = 0
  LEFT JOIN hivemind_app.hive_roles hr ON hr.account_id = ${account}.id AND hr.community_id = hp.community_id`;

/** The moderation columns those joins give: select them with `hivemindPostJoins`. */
export const HIVEMIND_POST_COLUMNS = "hp.is_muted, hp.muted_reasons, hp.is_hidden, hr.role_id";

/**
 * SQL selecting an author's standing from their hive_accounts_view row (alias `account`): hivemind's
 * grey flag (`is_grayed`: reputation at or below its line) and whether a SHARED_MUTE_LISTS account
 * mutes them (`listed`, by hivemind_app.muted's `following` index). `lists` is the parameter holding
 * SHARED_MUTE_LISTS. The one copy of this rule in SQL.
 */
export const authorStandingColumns = (account: string, lists: string) => `${account}.is_grayed,
  EXISTS (SELECT 1 FROM hivemind_app.muted m
          WHERE m.following = ${account}.id
            AND m.follower IN (SELECT id FROM hivemind_app.hive_accounts WHERE name = ANY(${lists})))
    AS listed`;

/** hivemind's facts about an item, as `HIVEMIND_POST_COLUMNS` (null when hivemind has no row). */
export interface HivemindPostFacts {
  is_muted: boolean | null;
  muted_reasons: number | null;
  is_hidden: boolean | null;
  role_id: number | null;
}

/** An author's standing, as `authorStandingColumns` selects it. */
export interface AuthorStandingFacts {
  is_grayed: boolean | null;
  listed: boolean | null;
}

/** The MODERATION mask from hivemind's post facts and the author's standing (src/domain/content/content.ts). */
export function moderationOfFacts(post: HivemindPostFacts, author: AuthorStandingFacts | undefined): number {
  return moderationOf({
    isMuted: post.is_muted,
    mutedReasons: post.muted_reasons,
    isHidden: post.is_hidden,
    authorGrayed: author?.is_grayed ?? null,
    authorRole: post.role_id,
    authorOnMuteList: author?.listed ?? false,
  });
}
