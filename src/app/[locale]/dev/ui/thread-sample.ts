import { routes } from "@/config/routes";
import { renderBody } from "@/domain/content/content-renderer";
import { buildCommentTree, pageOfThreads, type Comment } from "@/domain/comment/comment";
import { toUserRef } from "@/domain/user/user";

type SampleKey = "commentA" | "commentB" | "commentC" | "commentBot" | "postAuthor";

/**
 * A small thread for the catalogue: nesting, a reply cut at the depth limit, a hidden and an automated
 * comment; with `longBody`, one more comment of several paragraphs (the post page demo).
 */
export function sampleThread(s: (key: SampleKey) => string, created: string, edited: string, longBody: string | null = null) {
  const op = s("postAuthor");
  const base = (author: string, permlink: string, parentKey: string, body: string, extra: Partial<Comment> = {}): Comment => ({
    key: `${author}/${permlink}`,
    parentKey,
    author: toUserRef(author),
    permlink,
    url: routes.post(author, permlink),
    bodyHtml: renderBody(body, { variant: "comment" }),
    createdAt: created,
    editedAt: null,
    depth: 1,
    replyCount: 0,
    likeCount: 9,
    payout: { paidOut: false, milliHbd: 3 },
    visibility: { hidden: false, reasons: [] },
    automated: false,
    canDelete: false,
    ...extra,
  });
  const root = `${op}/almost-winter`;
  const { roots } = buildCommentTree(
    [
      base("cryptocoinkb", "c1", root, s("commentA"), { replyCount: 3 }),
      base(op, "c2", "cryptocoinkb/c1", s("commentB"), { depth: 2, replyCount: 1, editedAt: edited }),
      base("fairymist", "c3", root, s("commentC"), { visibility: { hidden: true, reasons: ["lowReputation"] } }),
      base("curation-bot", "c4", root, s("commentBot"), { automated: true }),
      ...(longBody ? [base("photographylover", "c5", root, longBody, { replyCount: 0, likeCount: 21 })] : []),
    ],
    root,
  );
  return pageOfThreads(roots, { offset: 0, threads: 20, budget: 80, threadBudget: 10, maxDepth: 6 }).threads;
}
