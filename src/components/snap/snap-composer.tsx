"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { CommunityPicker } from "@/components/community/community-picker";
import { useJoinedCommunities } from "@/components/content/posting-provider";
import { useRequireLogin } from "@/components/auth/use-require-login";
import { MarkdownComposer } from "@/components/content/markdown-composer";
import { useDraft } from "@/components/content/use-draft";
import { useVideoUpload } from "@/components/content/use-video-upload";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { EditIcon } from "@/components/ui/icons";
import { UserAvatar } from "@/components/user/user-avatar";
import { SNAP_MAX_LENGTH, snapLength } from "@/domain/snap/snap";
import { toUserRef } from "@/domain/user/user";

import { useSnapCompose } from "./snap-compose-provider";

const DRAFT_KEY = "snap:new";
/** The snap length rule in the composer (new snaps and edits): SNAP_MAX_LENGTH characters, pictures not counted. */
export const SNAP_CHARACTER_LIMIT = { max: SNAP_MAX_LENGTH, measure: snapLength };

/**
 * The snap composer's form: the writer's avatar beside the shared markdown composer (Write /
 * Preview, image by URL, Ctrl+Enter), counted in characters against SNAP_MAX_LENGTH, with a draft
 * on the device. Posting goes through the timeline's writing state (optimistic, rolled back on
 * failure); logged out, the button opens login first. Logged in, a community chip beside the Snap
 * button names a community (none by default; `SnapCompose.community` says which is preselected);
 * the list it opens says where the snap goes once a community is chosen.
 */
function SnapComposerForm({ onPosted, autoFocus = false }: { onPosted?: () => void; autoFocus?: boolean }) {
  const t = useTranslations("Snaps.composer");
  const session = useSession();
  const requireLogin = useRequireLogin();
  const compose = useSnapCompose();
  const draft = useDraft(DRAFT_KEY);
  // A Short (docs/AUTH.md §9 "Video uploads"): uploaded while the text is written, sent with the snap.
  const video = useVideoUpload("short");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!compose) return null;
  const { target } = compose;

  const submit = requireLogin("snap", (current) => {
    if (!target) return;
    const body = draft.value;
    const short = video.attachment;
    setPending(true);
    setError(null);
    // The snap shows at once at the top of the timeline; the box clears, and gets the text back on failure.
    draft.clear();
    onPosted?.();
    void compose.post(current, body, short).then((result) => {
      setPending(false);
      if (result.ok) video.reset();
      else {
        draft.setValue(body);
        if (result.error !== "cancelled") setError(t("failed"));
      }
    });
  });

  return (
    <div className="flex gap-3">
      {session ? <UserAvatar user={toUserRef(session.account)} size="lg" decorative /> : <Avatar name="?" size="lg" decorative />}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <MarkdownComposer
          value={draft.value}
          onChange={(value) => {
            draft.setValue(value);
            if (error) setError(null);
          }}
          onSubmit={submit}
          submitLabel={session ? t("submit") : t("loginToSnap")}
          placeholder={t("placeholder")}
          label={t("label")}
          pending={pending}
          error={target === null ? t("unavailable") : error}
          autoFocus={autoFocus}
          characterLimit={SNAP_CHARACTER_LIMIT}
          video={video}
          besideSubmit={session && target ? <SnapCommunityPicker account={session.account} app={target.source.app} disabled={pending} /> : null}
        />
      </div>
    </div>
  );
}

/**
 * The snap's community: the shared picker as a compact chip ("No community" first, then the author's
 * joined communities); with a community chosen, the list notes that the snap still goes to the app.
 */
function SnapCommunityPicker({ account, app, disabled }: { account: string; app: string; disabled: boolean }) {
  const t = useTranslations("Snaps.composer");
  const compose = useSnapCompose();
  const joined = useJoinedCommunities();
  const id = useId();
  if (!compose) return null;
  return (
    <CommunityPicker
      account={account}
      joined={joined}
      none={{ label: t("noCommunity"), detail: t("noCommunityDetail") }}
      value={compose.community}
      onChange={compose.chooseCommunity}
      id={id}
      disabled={disabled}
      compact={{ label: (name) => t("communityChip", { name }), note: compose.community ? t("destination", { app }) : null }}
    />
  );
}

/** The composer card at the top of the timeline, from `sm` up (phones use NewSnapButton). */
export function SnapComposer() {
  const t = useTranslations("Snaps.composer");
  return (
    <span className="contents max-sm:hidden">
      <Card as="section" aria-label={t("label")} data-slot="snap-composer">
        <SnapComposerForm />
      </Card>
    </span>
  );
}

/**
 * Phones (approved mobile layout): the round "New snap" button above the tab bar, opening the
 * composer in a bottom sheet.
 */
export function NewSnapButton() {
  const t = useTranslations("Snaps.composer");
  const [open, setOpen] = useState(false);
  return (
    <div className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-30 sm:hidden">
      <Button variant="brand" size="icon-lg" label={t("open")} onClick={() => setOpen(true)}>
        <EditIcon />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent placement="sheet">
          <DialogTitle>{t("open")}</DialogTitle>
          <SnapComposerForm autoFocus onPosted={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
