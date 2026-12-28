"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { DeleteIcon, EditIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { toast } from "@/components/ui/toast";
import { routes } from "@/config/routes";
import type { DraftSummary } from "@/domain/draft/draft";
import { deleteDraftAction } from "@/domain/draft/draft.actions";
import type { ActionResult } from "@/domain/session/session";

/**
 * The viewer's drafts of posts (the Drafts page), last edited first: each row opens the draft in the
 * composer and shows its title (or first words), community, when it was last edited and its word
 * count; Delete asks first. Empty: a short explanation and New post.
 */
export function DraftList({
  initial,
  reference,
  remove = deleteDraftAction,
}: {
  initial: DraftSummary[];
  /** "Now" for the edited times (ISO, read with the list). */
  reference: string;
  /** Deletes one (tests and /dev/ui replace it). */
  remove?: (id: string) => Promise<ActionResult>;
}) {
  const t = useTranslations("Drafts");
  const [drafts, setDrafts] = useState(initial);
  const [confirming, setConfirming] = useState<DraftSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!confirming) return;
    setDeleting(true);
    const result = await remove(confirming.id).catch(() => null);
    setDeleting(false);
    if (!result?.success) {
      toast.error(t("deleteFailed"));
      return;
    }
    setDrafts((list) => list.filter((draft) => draft.id !== confirming.id));
    setConfirming(null);
    toast.success(t("deleted"));
  };

  if (drafts.length === 0) {
    return (
      <EmptyState
        title={t("empty.title")}
        description={t("empty.description")}
        icon={EditIcon}
        action={
          <Button variant="primary" nativeButton={false} render={<Link href={routes.createPost()} />}>
            {t("newPost")}
          </Button>
        }
      />
    );
  }

  return (
    <>
      <Card as="section" padding="none" flushOnPhone aria-label={t("listLabel")} data-slot="draft-list">
        <ul className="divide-y divide-border">
          {drafts.map((draft) => (
            <li key={draft.id} className="flex items-center gap-2 py-1 pr-2 pl-4">
              <Link href={routes.createPost({ draft: draft.id })} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md py-2">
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
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription>{t("confirmBody", { name: confirming?.label || t("untitled") })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
            <Button variant="primary" loading={deleting} onClick={() => void confirmDelete()}>
              {t("confirmDelete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
