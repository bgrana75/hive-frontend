import type { SnapPage } from "@/domain/snap/snap";

import type { PostPage } from "./post";

/**
 * What a Hive permalink (`/@author/permlink`) is: a post (or a reply in a post's thread), or a snap
 * (or a reply in a snap's thread). Read on the server (the post page) or in the reader's browser
 * (src/client-chain), the same DTOs either way.
 */
export type Permalink = { kind: "post"; page: PostPage } | { kind: "snap"; page: SnapPage };
