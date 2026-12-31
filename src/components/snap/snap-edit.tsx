"use client";

import { useTranslations } from "next-intl";
import { createContext, useContext, useState, type ReactNode } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { CommentSourceLoader, type CommentSourceLoad } from "@/components/comment/comment-composer";
import { ContentDeleteMenu } from "@/components/content/content-delete";
import { MarkdownComposer } from "@/components/content/markdown-composer";
import { RenderedBody } from "@/components/content/rendered-body";
import { useDraft } from "@/components/content/use-draft";
import { usePostingError } from "@/components/content/use-posting-error";
import { routes } from "@/config/routes";
import { editedCommentBody, type CommentSource } from "@/domain/comment/comment-operation";
import { contentKey } from "@/domain/content/content";
import { previewBody } from "@/domain/content/content.actions";
import type { Session } from "@/domain/session/session";
import { submitPostingAction } from "@/domain/signing/posting.chain";

import { SNAP_CHARACTER_LIMIT } from "./snap-composer";
import { SnapMeta, type SnapMetaProps } from "./snap-meta";

/**
 * Editing one's own snap on its page, in place: Edit in the snap's "more" menu (before Delete)
 * opens the snap composer's editor over the body, with the current text fresh from the chain (the
 * one loader comments use, `CommentSourceLoader`); Save sends the `comment` posting action in edit
 * mode (the one edit pipeline: same parent and permlink, metadata kept by `editedCommentMetadata`,
 * a Short's player line put back, no comment_options), on either signing route. The new text shows
 * at once (rendered by the server's renderer when it arrives), the meta says "edited", and a failure
 * rolls back and reopens the editor with the text.
 */

type SnapKey = { author: string; permlink: string };

/** What the edit reaches outside the browser; replaced in tests and the /dev/ui demo (nothing sent). */
export interface SnapEditDeps {
  load?: CommentSourceLoad;
  send?: typeof submitPostingAction;
  render?: (body: string) => Promise<string | null>;
}

const renderSnapBody = async (body: string) => {
  const result = await previewBody(body, "snap");
  return result.success && result.data ? result.data.html : null;
};

/** What the page shows instead of the server's body: the edited text, then its rendered HTML. */
type Shown = { text: string; html: string | null };

interface SnapEdit {
  editing: boolean;
  shown: Shown | null;
  editedAt: string | null;
  start: () => void;
  cancel: () => void;
  save: (session: Session, source: CommentSource, text: string) => void;
  /** The text a failed save brought back to the editor (it reopens with it). */
  retryText: string | null;
  draftKey: string;
  load?: CommentSourceLoad;
}

const SnapEditContext = createContext<SnapEdit | null>(null);

export function SnapEditProvider({ snap, editedAt, deps = {}, children }: { snap: SnapKey; editedAt: string | null; deps?: SnapEditDeps; children: ReactNode }) {
  const { send = submitPostingAction, render = renderSnapBody } = deps;
  const showError = usePostingError();
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [edited, setEdited] = useState(editedAt);
  const [retryText, setRetryText] = useState<string | null>(null);
  const draftKey = `edit:${contentKey(snap.author, snap.permlink)}`;

  const save = (session: Session, source: CommentSource, text: string) => {
    const before = { shown, edited };
    const original = { body: source.body, metadata: source.metadata };
    setEditing(false);
    setRetryText(null);
    setShown({ text, html: null });
    setEdited(new Date().toISOString());
    void render(editedCommentBody(original, snap.author, text)).then((html) => {
      if (html !== null) setShown((current) => (current?.text === text ? { text, html } : current));
    });
    void send(session, "comment", {
      mode: "edit",
      parentAuthor: source.parentAuthor,
      parentPermlink: source.parentPermlink,
      permlink: snap.permlink,
      body: text,
      root: snap,
      original,
    }).then((result) => {
      if (result.ok) return;
      setShown(before.shown);
      setEdited(before.edited);
      if (result.error !== "cancelled") showError(result.error, "edit");
      setRetryText(text);
      setEditing(true);
    });
  };

  return (
    <SnapEditContext.Provider value={{ editing, shown, editedAt: edited, start: () => setEditing(true), cancel: () => setEditing(false), save, retryText, draftKey, load: deps.load }}>
      {children}
    </SnapEditContext.Provider>
  );
}

/** The snap's "more" menu for its author: Edit, then Delete. */
export function SnapOwnerMenu({ author, permlink }: SnapKey) {
  const edit = useContext(SnapEditContext);
  return <ContentDeleteMenu kind="snap" author={author} permlink={permlink} afterDelete={routes.snaps()} onEdit={edit?.start} />;
}

/** The snap's meta line, saying "edited" from the moment an edit is saved. */
export function SnapDetailMeta(props: SnapMetaProps) {
  const edit = useContext(SnapEditContext);
  return <SnapMeta {...props} editedAt={edit ? edit.editedAt : props.editedAt} />;
}

/** The body area: the editor while editing, else `children` (the body, its notice and double tap). */
export function SnapEditableArea({ snap, children }: { snap: SnapKey; children: ReactNode }) {
  const edit = useContext(SnapEditContext);
  if (!edit?.editing) return children;
  return (
    <CommentSourceLoader author={snap.author} permlink={snap.permlink} onClose={edit.cancel} load={edit.load}>
      {({ source, text }) => <SnapEditor edit={edit} source={source} text={text} />}
    </CommentSourceLoader>
  );
}

/** The snap's body: the server's HTML, or the edited version (plain text until its HTML arrives). */
export function SnapBody({ html }: { html: string }) {
  const edit = useContext(SnapEditContext);
  const shown = edit?.shown ?? null;
  if (shown === null) return <RenderedBody html={html} variant="snap" />;
  if (shown.html !== null) return <RenderedBody html={shown.html} variant="snap" />;
  return <p className="text-[15px] whitespace-pre-wrap opacity-70">{shown.text}</p>;
}

function SnapEditor({ edit, source, text }: { edit: SnapEdit; source: CommentSource; text: string }) {
  const t = useTranslations("Snaps.edit");
  const requireLogin = useRequireLogin();
  const draft = useDraft(edit.draftKey, edit.retryText ?? text);
  return (
    <div data-slot="snap-editor">
      <MarkdownComposer
        value={draft.value}
        onChange={draft.setValue}
        onSubmit={requireLogin("reply", (session) => {
          if (draft.value === text) {
            draft.clear();
            edit.cancel();
            return;
          }
          const body = draft.value;
          draft.clear();
          edit.save(session, source, body);
        })}
        onCancel={() => {
          draft.clear();
          edit.cancel();
        }}
        submitLabel={t("save")}
        placeholder={t("placeholder")}
        label={t("label")}
        characterLimit={SNAP_CHARACTER_LIMIT}
        autoFocus
      />
    </div>
  );
}
