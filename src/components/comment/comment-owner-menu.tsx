"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DeleteIcon, EditIcon, MoreIcon } from "@/components/ui/icons";

/**
 * The author's own actions on a comment, behind "more" in its header: Edit, and Delete behind a
 * confirmation. The chain refuses to delete a comment with replies or net positive votes, or after
 * payout; then Delete is disabled and says why.
 */
export function CommentOwnerMenu({ name, canDelete, onEdit, onDelete }: { name: string; canDelete: boolean; onEdit: () => void; onDelete: () => void }) {
  const t = useTranslations("Comments.owner");
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" label={t("menu", { name })} />}>
          <MoreIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onEdit}>
            <EditIcon aria-hidden />
            {t("edit")}
          </DropdownMenuItem>
          <DropdownMenuItem destructive disabled={!canDelete} onClick={() => setConfirming(true)}>
            <DeleteIcon aria-hidden />
            <span className="flex flex-col">
              {t("delete")}
              {canDelete ? null : <span className="text-xs font-normal text-muted-foreground">{t("cannotDelete")}</span>}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription>{t("confirmBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="secondary">{t("cancel")}</Button>} />
            <Button
              variant="primary"
              onClick={() => {
                setConfirming(false);
                onDelete();
              }}
            >
              {t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
