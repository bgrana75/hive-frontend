"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { usePostingError } from "@/components/content/use-posting-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DeleteIcon, EditIcon, MoreIcon } from "@/components/ui/icons";
import { toast } from "@/components/ui/toast";
import type { DeletionBlock } from "@/domain/comment/comment-operation";
import { checkDeletion } from "@/domain/content/content.actions";
import { submitPostingAction } from "@/domain/signing/posting.chain";

export type DeletableKind = "post" | "snap";

/** Where the dialog is: asking the chain, ready to delete, kept by the chain, or the chain could not be asked. */
type DialogState =
  | { step: "checking" }
  | { step: "ready"; root: { author: string; permlink: string } | null }
  | { step: "deleting"; root: { author: string; permlink: string } | null }
  | { step: "blocked"; block: DeletionBlock | "refused" };

/**
 * The author's Delete for their own root post or snap: a "more" menu with Delete, after Edit when
 * there is one (`onEdit`: a snap edits in place; `editHref` with `editInMenu`: the post's composer,
 * listed only where the page shows no Edit button of its own), then a dialog
 * that states the chain's rule (no replies, no net upvotes, before payout), asks the chain whether
 * it still holds (`checkDeletion`, fresh from a Hive API node), and only then offers the button.
 * When the chain keeps it, the dialog says why and offers Edit instead (`editHref`, posts). The
 * delete is the `deleteComment` posting action (either signing route); a refusal by the chain maps
 * to the same explanation. After it, the reader goes to `afterDelete` (the page is gone).
 * Nothing for anyone but the author.
 */
export function ContentDeleteMenu({
  kind,
  author,
  permlink,
  editHref,
  afterDelete,
  onEdit,
  editInMenu = false,
}: {
  kind: DeletableKind;
  author: string;
  permlink: string;
  editHref?: string;
  afterDelete: string;
  /** Edit in place: the menu's first item, and the dialog's "Edit instead" when the chain keeps it. */
  onEdit?: () => void;
  /** List `editHref` as the menu's first item (the post page on phones, where its Edit button gives way). */
  editInMenu?: boolean;
}) {
  const t = useTranslations("ContentDelete");
  const session = useSession();
  const [open, setOpen] = useState(false);
  if (!session || session.account !== author) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" label={t("menu", { kind })} />}>
          <MoreIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {onEdit ? (
            <DropdownMenuItem onClick={onEdit}>
              <EditIcon aria-hidden />
              {t("editItem")}
            </DropdownMenuItem>
          ) : editInMenu && editHref ? (
            <DropdownMenuItem render={<Link href={editHref} />}>
              <EditIcon aria-hidden />
              {t("editItem")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem destructive onClick={() => setOpen(true)}>
            <DeleteIcon aria-hidden />
            {t("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {open ? (
        <ContentDeleteDialog kind={kind} permlink={permlink} editHref={editHref} onEdit={onEdit} afterDelete={afterDelete} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function ContentDeleteDialog({
  kind,
  permlink,
  editHref,
  onEdit,
  afterDelete,
  onClose,
}: {
  kind: DeletableKind;
  permlink: string;
  editHref?: string;
  onEdit?: () => void;
  afterDelete: string;
  onClose: () => void;
}) {
  const t = useTranslations("ContentDelete");
  const session = useSession();
  const router = useRouter();
  const showError = usePostingError();
  const [state, setState] = useState<DialogState>({ step: "checking" });
  useEffect(() => {
    let current = true;
    void checkDeletion(permlink).then((result) => {
      if (!current) return;
      if (result.success) setState(result.data.block ? { step: "blocked", block: result.data.block } : { step: "ready", root: result.data.root });
      // Not asked (node down, rate limit): the author may still try; the chain decides.
      else setState({ step: "ready", root: null });
    });
    return () => {
      current = false;
    };
  }, [permlink]);

  const remove = async (root: { author: string; permlink: string } | null) => {
    if (!session) return;
    setState({ step: "deleting", root });
    // Without the chain's answer the root is unknown: the operation does not need it, and the
    // server's effect tells a post from a snap by its mirror row.
    const result = await submitPostingAction(session, "deleteComment", { permlink, root: root ?? { author: session.account, permlink } });
    if (result.ok) {
      toast.success(t("done"));
      onClose();
      router.replace(afterDelete);
      router.refresh();
      return;
    }
    if (result.error === "cannot-delete") {
      setState({ step: "blocked", block: "refused" });
      return;
    }
    showError(result.error, "delete");
    setState({ step: "ready", root });
  };

  const busy = state.step === "deleting";
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title", { kind })}</DialogTitle>
          <DialogDescription>{t("rule", { kind })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 text-sm" data-slot="delete-status" aria-live="polite">
          {state.step === "checking" ? <p className="text-muted-foreground">{t("checking")}</p> : null}
          {state.step === "ready" || state.step === "deleting" ? <p>{state.root ? t("allowed") : t("uncheckable")}</p> : null}
          {state.step === "blocked" ? (
            <>
              <p>{t(`blocked.${state.block}`)}</p>
              {editHref || onEdit ? <p className="text-muted-foreground">{t("editInstead")}</p> : null}
            </>
          ) : null}
        </div>
        <DialogFooter>
          {state.step === "blocked" ? (
            <>
              <DialogClose render={<Button variant="secondary">{t("close")}</Button>} />
              {editHref ? (
                <Button variant="primary" nativeButton={false} render={<Link href={editHref} />}>
                  {t("edit")}
                </Button>
              ) : onEdit ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    onClose();
                    onEdit();
                  }}
                >
                  {t("edit")}
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <DialogClose disabled={busy} render={<Button variant="secondary">{t("cancel")}</Button>} />
              <Button
                variant="primary"
                loading={busy}
                disabled={state.step === "checking"}
                onClick={() => state.step === "ready" && void remove(state.root)}
              >
                {t("confirm")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
