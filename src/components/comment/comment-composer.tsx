"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useRequireLogin } from "@/components/auth/use-require-login";
import { MarkdownComposer } from "@/components/content/markdown-composer";
import { useDraft } from "@/components/content/use-draft";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { CommentNode } from "@/domain/comment/comment";
import { loadCommentSource } from "@/domain/comment/comment.actions";
import { editableCommentText, type CommentSource } from "@/domain/comment/comment-operation";
import { contentKey } from "@/domain/content/content";

import { useThreadWriting } from "./comment-thread-context";

type Parent = { author: string; permlink: string; depth: number };

/**
 * A reply box: the shared markdown composer, a draft per target, the login gate, and posting
 * through the thread's writing state (optimistic, spaced, rolled back on failure). Inline under a
 * comment (`onClose`) or at the top of the comment section (`collapsed` until opened).
 */
export function CommentComposer({ parent, onClose, autoFocus = false }: { parent: Parent; onClose?: () => void; autoFocus?: boolean }) {
  const t = useTranslations("Composer");
  const session = useSession();
  const requireLogin = useRequireLogin();
  const writing = useThreadWriting();
  const draft = useDraft(`reply:${contentKey(parent.author, parent.permlink)}`);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!writing) return null;
  const submit = requireLogin("reply", (current) => {
    const body = draft.value;
    setPending(true);
    setError(null);
    // The reply shows at once in the thread; the box clears, and comes back with the text on failure.
    draft.clear();
    onClose?.();
    void writing.reply(current, parent, body).then((result) => {
      setPending(false);
      if (!result.ok) {
        draft.setValue(body);
        if (result.error !== "cancelled") setError(t("failed"));
      }
    });
  });
  return (
    <MarkdownComposer
      value={draft.value}
      onChange={(value) => {
        draft.setValue(value);
        if (error) setError(null);
      }}
      onSubmit={submit}
      onCancel={onClose}
      submitLabel={session ? t("submitReply") : t("loginToReply")}
      placeholder={parent.depth === 0 ? t("placeholderPost") : t("placeholderReply", { name: parent.author })}
      label={parent.depth === 0 ? t("labelPost") : t("labelReply", { name: parent.author })}
      pending={pending}
      error={error}
      autoFocus={autoFocus}
    />
  );
}

/** The top of the comment section: "Add a comment", opening the composer (login first when logged out). */
export function RootCommentComposer({ post }: { post: { author: string; permlink: string } }) {
  const t = useTranslations("Comments");
  const requireLogin = useRequireLogin();
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="secondary" className="self-start" onClick={requireLogin("reply", () => setOpen(true))}>
        {t("addComment")}
      </Button>
    );
  }
  return <CommentComposer parent={{ ...post, depth: 0 }} onClose={() => setOpen(false)} autoFocus />;
}

export type CommentSourceLoad = typeof loadCommentSource;

/**
 * One of the viewer's own replies or snaps, fresh from the chain, as Edit opens it: loading, a
 * failure with Cancel, then `children` with the source and the text to edit (`editableCommentText`).
 * The one loader both the thread's edit box and the snap's use.
 */
export function CommentSourceLoader({
  author,
  permlink,
  onClose,
  load = loadCommentSource,
  children,
}: {
  author: string;
  permlink: string;
  onClose: () => void;
  /** Replaced only by the /dev/ui demo and tests. */
  load?: CommentSourceLoad;
  children: (loaded: { source: CommentSource; text: string }) => ReactNode;
}) {
  const t = useTranslations("Composer");
  const [source, setSource] = useState<CommentSource | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void load(permlink).then((result) => {
      if (!live) return;
      if (result.success && result.data) setSource(result.data);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [permlink, load]);

  if (failed) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {t("editLoadFailed")}{" "}
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t("cancel")}
        </Button>
      </p>
    );
  }
  if (source === null) return <Skeleton className="h-28 w-full rounded-lg" />;
  return children({ source, text: editableCommentText(source, author) });
}

/** Editing one of the viewer's comments: loads its current version, then the same composer. */
export function EditCommentComposer({ comment, onClose }: { comment: CommentNode; onClose: () => void }) {
  return (
    <CommentSourceLoader author={comment.author.name} permlink={comment.permlink} onClose={onClose}>
      {({ source, text }) => <EditForm comment={comment} source={source} text={text} onClose={onClose} />}
    </CommentSourceLoader>
  );
}

function EditForm({ comment, source, text, onClose }: { comment: CommentNode; source: CommentSource; text: string; onClose: () => void }) {
  const t = useTranslations("Composer");
  const writing = useThreadWriting();
  const requireLogin = useRequireLogin();
  const draft = useDraft(`edit:${comment.key}`, text);
  if (!writing) return null;
  return (
    <MarkdownComposer
      value={draft.value}
      onChange={draft.setValue}
      onSubmit={requireLogin("reply", (session) => {
        const body = draft.value;
        draft.clear();
        onClose();
        if (body === text) return;
        void writing.edit(session, comment, body, { body: source.body, metadata: source.metadata }).then((result) => {
          if (!result.ok) draft.setValue(body);
        });
      })}
      onCancel={() => {
        draft.clear();
        onClose();
      }}
      submitLabel={t("submitEdit")}
      placeholder={t("placeholderReply", { name: comment.author.name })}
      label={t("labelEdit")}
      autoFocus
    />
  );
}
