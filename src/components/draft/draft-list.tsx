"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { DeleteIcon, EditIcon, PostsIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { toast } from "@/components/ui/toast";
import { routes } from "@/config/routes";
import type { DraftKind, DraftSummary } from "@/domain/draft/draft";
import { deleteDraftAction, renameTemplateAction } from "@/domain/draft/draft.actions";
import type { ActionResult } from "@/domain/session/session";

import { RenameTemplateDialog } from "./template-dialogs";

/**
 * The viewer's drafts of posts, or templates (the Drafts page), last edited first: each row opens
 * the draft in the composer (a template starts a new post from it) and shows its title (or first
 * words; a template its name), community, when it was last edited and its word count; Delete asks
 * first, a template can be renamed. Empty: a short explanation (and New post for drafts).
 */
export function DraftList({
  initial,
  reference,
  kind = "draft",
  remove = deleteDraftAction,
  rename = renameTemplateAction,
}: {
  initial: DraftSummary[];
  /** "Now" for the edited times (ISO, read with the list). */
  reference: string;
  kind?: DraftKind;
  /** Deletes one (tests and /dev/ui replace it). */
  remove?: (id: string) => Promise<ActionResult>;
  /** Renames a template (tests and /dev/ui replace it). */
  rename?: (input: { id: string; name: string }) => Promise<ActionResult>;
}) {
  const t = useTranslations("Drafts");
  const words = useListWords(kind);
  const [drafts, setDrafts] = useState(initial);
  const [confirming, setConfirming] = useState<DraftSummary | null>(null);
  const [renaming, setRenaming] = useState<DraftSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!confirming) return;
    setDeleting(true);
    const result = await remove(confirming.id).catch(() => null);
    setDeleting(false);
    if (!result?.success) {
      toast.error(words.deleteFailed);
      return;
    }
    setDrafts((list) => list.filter((draft) => draft.id !== confirming.id));
    setConfirming(null);
    toast.success(words.deleted);
  };

  if (drafts.length === 0) {
    return (
      <EmptyState
        title={words.emptyTitle}
        description={words.emptyDescription}
        icon={kind === "draft" ? EditIcon : PostsIcon}
        action={
          kind === "draft" ? (
            <Button variant="primary" nativeButton={false} render={<Link href={routes.createPost()} />}>
              {t("newPost")}
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <>
      <Card as="section" padding="none" flushOnPhone aria-label={words.listLabel} data-slot="draft-list" data-kind={kind}>
        <ul className="divide-y divide-border">
          {drafts.map((draft) => (
            <li key={draft.id} className="flex items-center gap-2 py-1 pr-2 pl-4">
              <Link href={kind === "draft" ? routes.createPost({ draft: draft.id }) : routes.createPost({ template: draft.id })} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md py-2">
                <span className={draft.label ? "truncate font-medium" : "truncate font-medium text-muted-foreground"}>{draft.label || t("untitled")}</span>
                <span className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
                  <span className="max-w-full truncate">{draft.community ? draft.community.title : t("noCommunity")}</span>
                  <span aria-hidden>·</span>
                  <span>
                    {t.rich("edited", { time: () => <RelativeTime date={draft.updatedAt} reference={reference} /> })}
                  </span>
                  <span aria-hidden>·</span>
                  <span>{t("words", { count: draft.words })}</span>
                </span>
              </Link>
              {kind === "template" ? (
                <Button variant="ghost" size="icon" label={t("templates.rename", { name: draft.label })} onClick={() => setRenaming(draft)}>
                  <EditIcon aria-hidden />
                </Button>
              ) : null}
              <Button variant="ghost" size="icon" label={t("delete", { name: draft.label || t("untitled") })} onClick={() => setConfirming(draft)}>
                <DeleteIcon aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      </Card>
      <Dialog open={confirming !== null} onOpenChange={(open) => (open ? null : setConfirming(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{words.confirmTitle}</DialogTitle>
            <DialogDescription>{words.confirmBody(confirming?.label || t("untitled"))}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
            <Button variant="primary" loading={deleting} onClick={() => void confirmDelete()}>
              {t("confirmDelete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {kind === "template" ? (
        <RenameTemplateDialog
          template={renaming}
          onOpenChange={(open) => (open ? null : setRenaming(null))}
          rename={(id, name) => rename({ id, name })}
          onRenamed={(id, name) => setDrafts((list) => list.map((item) => (item.id === id ? { ...item, label: name } : item)))}
        />
      ) : null}
    </>
  );
}

/** The words that differ between the drafts list and the templates list. */
function useListWords(kind: DraftKind) {
  const t = useTranslations("Drafts");
  if (kind === "draft") {
    return {
      listLabel: t("listLabel"),
      emptyTitle: t("empty.title"),
      emptyDescription: t("empty.description"),
      confirmTitle: t("confirmTitle"),
      confirmBody: (name: string) => t("confirmBody", { name }),
      deleted: t("deleted"),
      deleteFailed: t("deleteFailed"),
    };
  }
  return {
    listLabel: t("templates.listLabel"),
    emptyTitle: t("templates.empty.title"),
    emptyDescription: t("templates.empty.description"),
    confirmTitle: t("templates.confirmTitle"),
    confirmBody: (name: string) => t("templates.confirmBody", { name }),
    deleted: t("templates.deleted"),
    deleteFailed: t("templates.deleteFailed"),
  };
}
