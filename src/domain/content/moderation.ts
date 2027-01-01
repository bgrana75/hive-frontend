import { moderationOf } from "./content";

/**
 * hivemind's moderation facts about an item and its author, and the MODERATION mask they give:
 * pure, shared by the DALs (their SQL is moderation.data.ts) and the browser's chain reads.
 */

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
