import { z } from "zod";

import { bridgeThreadNeedsDiscussion, bridgeThreadRead, commentTreeOf, type CommentTree } from "@/domain/comment/comment-map";
import { bridgePostSchema, bridgeRoot, type BridgePost } from "@/domain/content/bridge";
import { SNAP_CONTAINERS } from "@/domain/content/content";
import { bridgeLookupRow, toChainContent, type ChainContent } from "@/domain/content/content-record";
import type { BodyRender, RenderVariant } from "@/domain/content/content-renderer";
import type { Permalink } from "@/domain/post/permalink";
import type { PostFeedPage, PostPage } from "@/domain/post/post";
import {
  crossPostRowOf,
  isHiddenPost,
  toChainPostRow,
  toCrossPostHeader,
  toPostDetail,
  toPostSummary,
  type PostDetailRow,
} from "@/domain/post/post-map";
import { isSnapContainer } from "@/domain/snap/snap";
import { toChainSnapRow, toSnapDetail } from "@/domain/snap/snap-map";
import { rawReputationOf, type UserProfile } from "@/domain/user/user";
import { bridgeProfileRow, bridgeProfileSchema, toUserProfile } from "@/domain/user/user-map";

import { HiveApiError, hiveApi, type HiveApi } from "./hive-api";

/**
 * What a page shows, read by the reader's browser from public Hive API nodes (docs/HAFSQL_NOTES.md
 * §20) and built by the SAME mappers the server uses (src/domain/*-map.ts, content-record.ts), so a
 * post read here is the DTO the server would have rendered. What only our database knows (likes,
 * reblogs in our index, automated accounts, a community's NSFW flag) is not asked for: those show
 * as zero or unknown until the reader signs in.
 */

const NO_COUNTS: ReadonlyMap<string, number> = new Map();
const NO_NAMES: ReadonlySet<string> = new Set();

/** The content renderer, loaded on first use (it is not in any page's first bundle). */
async function renderer(variant: RenderVariant): Promise<BodyRender> {
  const { renderBody } = await import("@/domain/content/content-renderer");
  return (body, extras) => renderBody(body, { variant, ...extras });
}

async function bridgePost(api: HiveApi, author: string, permlink: string): Promise<BridgePost | null> {
  try {
    return await api.call("bridge.get_post", { author, permlink }, bridgePostSchema);
  } catch (error) {
    if (error instanceof HiveApiError && error.kind === "unknown") return null;
    throw error;
  }
}

const chainOf = (post: BridgePost): ChainContent => toChainContent(bridgeLookupRow(post, bridgeRoot(post)), "fallback");

/** A root post as the mirror's row: the community's title from the bridge, reputations from its display score. */
function postRowOf(post: BridgePost, chain: ChainContent): PostDetailRow | null {
  if (!chain.record || chain.parentAuthor !== "") return null;
  const community = chain.record.community === null ? undefined : { title: post.community_title ?? chain.record.community, isNsfw: false };
  const reputations = new Map([[post.author, BigInt(rawReputationOf(post.author_reputation))]]);
  return toChainPostRow(chain, chain.record, community, NO_COUNTS, reputations, NO_COUNTS);
}

/** Levels walked up from a reply to its snap (as the server's fallback walk). */
const SNAP_WALK_MAX_LEVELS = 8;

async function snapAncestor(api: HiveApi, start: BridgePost): Promise<BridgePost | null> {
  let post: BridgePost | null = start;
  for (let level = 0; post && level < SNAP_WALK_MAX_LEVELS; level++) {
    const parent: string = post.parent_author ?? "";
    if (parent === "") return null;
    if (isSnapContainer(parent)) return post;
    post = await bridgePost(api, parent, post.parent_permlink ?? "");
  }
  return null;
}

/**
 * A permalink read in the browser, as the post page reads it on the server (`getPostPage`, then
 * `getSnapPage`): a post, a reply (its root post, focused), a cross-post (its original), a snap or a
 * reply in a snap's thread. Null when it does not exist. Throws `HiveApiError` when no node answers.
 */
export async function readPermalink(author: string, permlink: string, api: HiveApi = hiveApi()): Promise<Permalink | null> {
  const post = await bridgePost(api, author, permlink);
  if (!post) return null;
  const chain = chainOf(post);
  const asOf = new Date();
  if (SNAP_CONTAINERS.includes(chain.rootAuthor) && chain.parentAuthor !== "") {
    const snapPost = isSnapContainer(chain.parentAuthor) ? post : await snapAncestor(api, post);
    if (!snapPost) return null;
    const render = await renderer("snap");
    const snap = toSnapDetail(toChainSnapRow(chainOf(snapPost), NO_COUNTS), asOf, render);
    return { kind: "snap", page: { snap, focus: snapPost === post ? null : { author, permlink } } };
  }
  const render = await renderer("post");
  if (chain.parentAuthor === "") {
    const row = postRowOf(post, chain);
    if (!row) return null;
    const original = await crossPostOriginal(api, row, asOf, render);
    return { kind: "post", page: original ?? { post: toPostDetail(row, asOf, render), focus: null } };
  }
  const root = await bridgePost(api, chain.rootAuthor, chain.rootPermlink);
  const rootRow = root ? postRowOf(root, chainOf(root)) : null;
  return rootRow ? { kind: "post", page: { post: toPostDetail(rootRow, asOf, render), focus: { author, permlink } } } : null;
}

/** A cross-post's page: its original's, with the "Cross-posted by" line (as `crossPostPage` on the server). */
async function crossPostOriginal(api: HiveApi, row: PostDetailRow, asOf: Date, render: BodyRender): Promise<PostPage | null> {
  if (!row.cross_post_author || !row.cross_post_permlink) return null;
  const post = await bridgePost(api, row.cross_post_author, row.cross_post_permlink);
  const originalRow = post ? postRowOf(post, chainOf(post)) : null;
  if (!originalRow || originalRow.cross_post_author) return null;
  return { post: { ...toPostDetail(originalRow, asOf, render), crossPost: toCrossPostHeader(crossPostRowOf(row)) }, focus: null };
}

const discussionSchema = z.record(z.string(), bridgePostSchema);

/**
 * The thread under `author/permlink`, read in the browser as `getComments` reads it on the server's
 * fallback (the anchor, then its discussion when it is no larger than a HafSQL read); pages of it
 * come from `commentPageOf` (src/domain/comment/comment-map.ts), as on the server. Null when the
 * anchor does not exist.
 */
export async function readCommentTree(author: string, permlink: string, api: HiveApi = hiveApi()): Promise<CommentTree | null> {
  const anchor = await bridgePost(api, author, permlink);
  if (!anchor) return null;
  const posts = bridgeThreadNeedsDiscussion(anchor) ? await api.call("bridge.get_discussion", { author, permlink }, discussionSchema) : {};
  return commentTreeOf(bridgeThreadRead(anchor, posts), { asOf: new Date(), render: await renderer("comment"), automated: NO_NAMES, likes: NO_COUNTS });
}

/** A profile header read in the browser (`bridge.get_profile`), or null for an unknown account. Its own Hive Power is not read. */
export async function readProfile(account: string, api: HiveApi = hiveApi()): Promise<UserProfile | null> {
  try {
    return toUserProfile(bridgeProfileRow(await api.call("bridge.get_profile", { account }, bridgeProfileSchema)));
  } catch (error) {
    if (error instanceof HiveApiError && error.kind === "unknown") return null;
    throw error;
  }
}

/** Posts per page of an account's list read in the browser (the bridge's own cap). */
export const ACCOUNT_POSTS_PAGE = 20;

/** A page cursor of an account's list read in the browser: the last post read, `author/permlink`. */
const cursorOf = (post: { author: string; permlink: string }) => `${post.author}/${post.permlink}`;

/**
 * An account's root posts, newest first (`bridge.get_account_posts`, sort `posts`), after `cursor`
 * (the last one read), as the feed's page (`PostFeed` shows it). Reblogs, cross-posts and hidden posts
 * are left out, as the server's author feed does.
 */
export async function readAccountPosts(account: string, cursor: string | null, api: HiveApi = hiveApi()): Promise<PostFeedPage> {
  const [startAuthor, startPermlink] = cursor?.split("/") ?? [];
  const start = startAuthor && startPermlink ? { start_author: startAuthor, start_permlink: startPermlink } : {};
  const posts = await api.call("bridge.get_account_posts", { account, sort: "posts", limit: ACCOUNT_POSTS_PAGE, ...start }, z.array(bridgePostSchema));
  const asOf = new Date();
  const fresh = cursor ? posts.filter((post) => cursorOf(post) !== cursor) : posts;
  const items = fresh.flatMap((post) => {
    const row = postRowOf(post, chainOf(post));
    return row && row.author === account && !row.cross_post_author && !isHiddenPost(row) ? [toPostSummary(row, asOf)] : [];
  });
  const last = posts.at(-1);
  return { posts: items, nextCursor: posts.length < ACCOUNT_POSTS_PAGE || !last ? null : cursorOf(last), asOf: asOf.toISOString() };
}
