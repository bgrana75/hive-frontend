import "server-only";

import { getSnapPage } from "@/domain/snap/snap.data";
import { isExpectedRefusal } from "@/domain/source/source.data";

import type { Permalink } from "./permalink";
import { getPostPage } from "./post.data";

/**
 * What a Hive permalink is: a post (or a reply in a post's thread), else a snap (or a reply in a
 * snap's thread), else null; `unavailable` when the chain reads were refused now (an expected
 * refusal: the page's error state, not thrown). The post DAL hands snap threads over (it returns
 * null for them), so a post costs one lookup and only a URL that is not a post tries the snap DAL.
 */
export async function getPermalink(author: string, permlink: string): Promise<Permalink | null | "unavailable"> {
  try {
    const post = await getPostPage(author, permlink);
    if (post) return { kind: "post", page: post };
    const snap = await getSnapPage(author, permlink);
    return snap ? { kind: "snap", page: snap } : null;
  } catch (error) {
    if (isExpectedRefusal(error)) return "unavailable";
    throw error;
  }
}

