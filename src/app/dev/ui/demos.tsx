"use client";

/**
 * Interactive pieces of /dev/ui. They hold demo state only, so the shared components can be seen
 * pressed, pending and loading. Nothing here talks to the chain or the server.
 */
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ActionBar, type ActionBarVariant } from "@/components/content/action-bar";
import { TextField } from "@/components/form/text-field";
import { LikeButton } from "@/components/like/like-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InfoIcon, MoreIcon } from "@/components/ui/icons";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { VoteDirection } from "@/components/vote/vote-badge";

const FAKE_BROADCAST_MS = 700;

/** A like that toggles optimistically and shows the pending state while a fake broadcast runs. */
export function LikeDemo({ liked: initialLiked, count: initialCount, size }: { liked: boolean; count: number; size?: "md" | "sm" }) {
  const [liked, setLiked] = useState(initialLiked);
  const [pending, setPending] = useState(false);
  const toggle = () => {
    setLiked((value) => !value);
    setPending(true);
    window.setTimeout(() => setPending(false), FAKE_BROADCAST_MS);
  };
  const count = initialCount - (initialLiked ? 1 : 0) + (liked ? 1 : 0);
  return <LikeButton liked={liked} count={count} pending={pending} onToggle={toggle} size={size} />;
}

export type ActionBarDemoProps = {
  variant: ActionBarVariant;
  likes: number;
  replies: number;
  amount: string;
  paidOut?: boolean;
};

/** A working action bar: heart, save and vote toggle; tip and share show a toast. */
export function ActionBarDemo({ variant, likes, replies, amount, paidOut }: ActionBarDemoProps) {
  const t = useTranslations("DevUi.toasts");
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [vote, setVote] = useState<VoteDirection | null>(null);
  const toggleVote = (direction: VoteDirection) => setVote((current) => (current === direction ? null : direction));
  return (
    <ActionBar
      variant={variant}
      like={{ liked, count: likes + (liked ? 1 : 0), onToggle: () => setLiked((value) => !value) }}
      replies={{ count: replies, onReply: () => toast(t("reply")) }}
      vote={{ amount, paidOut, vote, onUpvote: () => toggleVote("up"), onDownvote: () => toggleVote("down") }}
      onTip={() => toast(t("tip"))}
      save={{ saved, onToggle: () => setSaved((value) => !value) }}
      onShare={() => toast(t("share"))}
    />
  );
}

export function DialogDemo() {
  const t = useTranslations("DevUi.overlays");
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary" />}>{t("openDialog")}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("dialogTitle")}</DialogTitle>
          <DialogDescription>{t("dialogDescription")}</DialogDescription>
        </DialogHeader>
        <TextField label={t("dialogField")} placeholder={t("dialogPlaceholder")} />
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
          <DialogClose render={<Button variant="primary" />}>{t("confirm")}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DropdownDemo() {
  const t = useTranslations("DevUi.overlays");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" label={t("moreActions")} />}>
        <MoreIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup label={t("menuLabel")}>
          <DropdownMenuItem>{t("menuCopyLink")}</DropdownMenuItem>
          <DropdownMenuItem>{t("menuMute")}</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem defaultChecked>{t("menuShowImages")}</DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive>{t("menuReport")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TooltipDemo() {
  const t = useTranslations("DevUi.overlays");
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" label={t("tooltipTrigger")} />}>
        <InfoIcon />
      </TooltipTrigger>
      <TooltipContent>{t("tooltipText")}</TooltipContent>
    </Tooltip>
  );
}

export function ToastDemo() {
  const t = useTranslations("DevUi.toasts");
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => toast(t("info"))}>
        {t("showInfo")}
      </Button>
      <Button variant="secondary" onClick={() => toast.success(t("success"))}>
        {t("showSuccess")}
      </Button>
      <Button variant="secondary" onClick={() => toast.error(t("error"))}>
        {t("showError")}
      </Button>
    </div>
  );
}

/** Loads twice, then reports the end of the list. */
export function LoadMoreDemo() {
  const [loads, setLoads] = useState(0);
  const [loading, setLoading] = useState(false);
  const loadMore = () => {
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      setLoads((value) => value + 1);
    }, FAKE_BROADCAST_MS);
  };
  return <LoadMore onLoadMore={loadMore} loading={loading} done={loads >= 2} />;
}
