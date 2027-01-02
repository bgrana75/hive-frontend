import "server-only";

import { getMirroredSnapPage, getSnapPage } from "@/domain/snap/snap.data";
import { isExpectedRefusal } from "@/domain/source/source.data";

import type { Permalink } from "./permalink";
import { getMirroredPostPage, getPostPage } from "./post.data";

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

/**
 * A permalink from our mirror alone, for a page whose chain reads the reader's browser makes
 * (`readsChainInBrowser`): `deleted` when the mirror knows it was deleted, null when it does not
 * hold it (the browser reads it: `BrowserPermalink`). Never a chain read.
 */
export async function getMirroredPermalink(author: string, permlink: string): Promise<Permalink | "deleted" | null> {
  const post = await getMirroredPostPage(author, permlink);
  if (post === "deleted") return "deleted";
  if (post) return { kind: "post", page: post };
  const snap = await getMirroredSnapPage(author, permlink);
  if (snap === "deleted") return "deleted";
  return snap ? { kind: "snap", page: snap } : null;
}
