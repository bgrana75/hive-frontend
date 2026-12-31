"use client";

/**
 * Interactive pieces of /dev/ui. They hold demo state only, so the shared components can be seen
 * pressed, pending and loading. Nothing here talks to the chain; the composer's Preview uses the
 * real (server-side) renderer.
 */
import { useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";

import type { CreationStatus } from "@/domain/account-creation/account-creation";

import { CreateAccountPanel, type CreateAccountDeps } from "@/components/account-creation/create-account-panel";
import { AccountAvatar } from "@/components/auth/account-menu";
import { SessionProvider } from "@/components/auth/session-provider";

import { CommentOwnerMenu } from "@/components/comment/comment-owner-menu";
import { CommunityPicker } from "@/components/community/community-picker";
import { CrossPostDialog, type CrossPostTarget } from "@/components/cross-post/cross-post-dialog";
import { DraftList } from "@/components/draft/draft-list";
import { DraftSaveStatusLine } from "@/components/post/draft-save-status";
import { PostComposer } from "@/components/post/post-composer";
import type { DraftServer } from "@/components/post/use-post-draft";
import { ActionBar, type ActionBarVariant } from "@/components/content/action-bar";
import { ComposerToolbar } from "@/components/content/composer-toolbar";
import { FoldRow } from "@/components/content/fold-row";
import type { ToolSet } from "@/components/content/composer-tools";
import { MarkdownComposer } from "@/components/content/markdown-composer";
import { useVideoUpload, type VideoThumbnailState, type VideoUploadDeps, type VideoUploadPhase } from "@/components/content/use-video-upload";
import { probeVideo } from "@/components/content/video-probe";
import type { PostOutcome } from "@/components/content/video-upload-client";
import { VideoUploadRow } from "@/components/content/video-upload-row";
import { RelationToggleButton } from "@/components/content/relation-button";
import { TagsField } from "@/components/form/tags-field";
import { TextField } from "@/components/form/text-field";
import { LikeControl } from "@/components/like/like-control";
import { LikersPanel } from "@/components/like/likers-panel";
import { ReblogControl, ReblogExplainer } from "@/components/reblog/reblog-control";
import { RebloggersPanel } from "@/components/reblog/rebloggers-panel";
import { ProfileEditForm, type ProfileEditDeps } from "@/components/user/profile-edit-form";
import { SNAP_CHARACTER_LIMIT } from "@/components/snap/snap-composer";
import { SnapDetail } from "@/components/snap/snap-detail";
import { ContentSettings } from "@/components/content/content-settings";
import { ReadingPrivacySettings } from "@/components/reading/reading-privacy-settings";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContentDeleteMenu } from "@/components/content/content-delete";
import { ContentHeader } from "@/components/content/content-header";
import { PostMeta } from "@/components/post/post-meta";
import { PostOwnerActions } from "@/components/post/post-owner-actions";
import { PageTitle } from "@/components/shell/page-title";
import { SnapMeta } from "@/components/snap/snap-meta";
import { routes } from "@/config/routes";
import type { PostSummary } from "@/domain/post/post";
import type { SnapSummary } from "@/domain/snap/snap";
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
import type { LoadOutcome } from "@/components/list/use-auto-load";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Slider } from "@/components/ui/slider";
import { SuggestionList } from "@/components/ui/suggestion-list";
import { UserAvatar } from "@/components/user/user-avatar";
import { ManaSummary, ManaTooltipText, type ManaLevels } from "@/components/vote/mana-bars";
import { VoteBadge, type VoteDirection } from "@/components/vote/vote-badge";
import { VotersPanel } from "@/components/vote/voters-panel";
import { VoteWeightPanel } from "@/components/vote/vote-weight-panel";
import { toCommunityRef, type CommunityRef, type CommunitySummary } from "@/domain/community/community";
import { formatPayout, MAX_TAG_LENGTH } from "@/domain/content/content";
import type { ImageUploadError, ImageUploadResult } from "@/domain/media/image-upload";
import type { VideoUploadMode } from "@/domain/media/video-upload";
import { LIKERS_PAGE_SIZE, withViewerLike, type Liker } from "@/domain/like/like";
import { REBLOGGERS_PAGE_SIZE, type Reblogger } from "@/domain/reblog/reblog";
import { NO_VIEWER } from "@/domain/session/session";
import type { EditableProfile } from "@/domain/user/profile-edit";
import { toUserRef } from "@/domain/user/user";
import { parsePostTag } from "@/domain/post/post-operation";
import { draftSummaryOf, type Draft, type DraftKind, type DraftSummary } from "@/domain/draft/draft";
import type { SnapDetail as SnapDetailDto } from "@/domain/snap/snap";
import {
  estimateVoteMilliHbd,
  MANA_REGENERATION_SECONDS,
  manaPercent,
  percentToWeight,
  pinVoter,
  VOTERS_PAGE_SIZE,
  type Voter,
  type VotePower,
  type VoterSort,
} from "@/domain/vote/vote";

const FAKE_BROADCAST_MS = 700;

/**
 * A like that toggles optimistically and shows the pending state while a fake broadcast runs; its
 * count opens who liked (sample accounts, paged locally; the viewer "demo-viewer" on top once liked).
 */
export function LikeDemo({
  liked: initialLiked,
  count: initialCount,
  size,
  pending: alwaysPending = false,
  status = "ready",
}: {
  liked: boolean;
  count: number;
  size?: "md" | "sm";
  pending?: boolean;
  status?: "ready" | "loading" | "error";
}) {
  const [liked, setLiked] = useState(initialLiked);
  const [pending, setPending] = useState(false);
  const [taps, setTaps] = useState(0);
  const toggle = () => {
    setLiked((value) => !value);
    setTaps((value) => value + 1);
    setPending(true);
    window.setTimeout(() => setPending(false), FAKE_BROADCAST_MS);
  };
  const count = initialCount - (initialLiked ? 1 : 0) + (liked ? 1 : 0);
  const likers = useDemoLikers(initialCount - (initialLiked ? 1 : 0), liked, status);
  return <LikeControl liked={liked} count={count} pending={pending || alwaysPending} onToggle={toggle} size={size} taps={taps} {...likers} />;
}

/** The likers list of a demo heart: `others` sample accounts paged locally, the demo viewer on top once liked. */
function useDemoLikers(others: number, liked: boolean, status: "ready" | "loading" | "error" = "ready") {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(LIKERS_PAGE_SIZE);
  const list = DEMO_LIKERS.slice(0, Math.max(0, others));
  return {
    likersOpen: open,
    onLikersOpenChange: setOpen,
    likersPanel: (
      <LikersPanel
        likers={withViewerLike(list.slice(0, shown), "demo-viewer", liked, DEMO_REFERENCE)}
        viewer="demo-viewer"
        status={status}
        hasMore={shown < list.length}
        onMore={() => setShown((current) => current + LIKERS_PAGE_SIZE)}
        onRetry={() => undefined}
        reference={DEMO_REFERENCE}
      />
    ),
  };
}

/**
 * A Reblog control that toggles with a fake broadcast; `explain` shows the first-reblog confirmation
 * before turning on; its count opens sample rebloggers (the demo viewer on top once reblogged).
 * Without `count` it is the button alone (a post outside our index).
 */
export function ReblogDemo({
  reblogged: initial,
  count: initialCount,
  explain = false,
  pending: alwaysPending = false,
  status = "ready",
}: {
  reblogged: boolean;
  count?: number;
  explain?: boolean;
  pending?: boolean;
  status?: "ready" | "loading" | "error";
}) {
  const [reblogged, setReblogged] = useState(initial);
  const [pending, setPending] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const flip = () => {
    setReblogged((value) => !value);
    setPending(true);
    window.setTimeout(() => setPending(false), FAKE_BROADCAST_MS);
  };
  const others = initialCount === undefined ? null : initialCount - (initial ? 1 : 0);
  const rebloggers = useDemoRebloggers(others ?? 0, reblogged, status);
  return (
    <ReblogControl
      reblogged={reblogged}
      count={others === null ? null : others + (reblogged ? 1 : 0)}
      pending={pending || alwaysPending}
      onToggle={() => (explain && !reblogged ? setExplaining(true) : flip())}
      {...(others === null ? {} : rebloggers)}
      explainer={
        <ReblogExplainer
          open={explaining}
          onOpenChange={setExplaining}
          onConfirm={() => {
            setExplaining(false);
            flip();
          }}
        />
      }
    />
  );
}

/** The rebloggers list of a demo Reblog control, paged locally. */
function useDemoRebloggers(others: number, reblogged: boolean, status: "ready" | "loading" | "error") {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(REBLOGGERS_PAGE_SIZE);
  const list: Reblogger[] = [
    ...(reblogged ? [{ reblogger: toUserRef("demo-viewer"), rebloggedAt: DEMO_REFERENCE }] : []),
    ...DEMO_LIKERS.slice(0, Math.max(0, others)).map(({ liker, likedAt }) => ({ reblogger: liker, rebloggedAt: likedAt })),
  ];
  return {
    rebloggersOpen: open,
    onRebloggersOpenChange: setOpen,
    rebloggersPanel: (
      <RebloggersPanel
        rebloggers={list.slice(0, shown)}
        viewer="demo-viewer"
        status={status}
        hasMore={shown < list.length}
        onMore={() => setShown((current) => current + REBLOGGERS_PAGE_SIZE)}
        onRetry={() => undefined}
        reference={DEMO_REFERENCE}
      />
    ),
  };
}

export type ActionBarDemoProps = {
  variant: ActionBarVariant;
  likes: number;
  replies: number;
  amount: string;
  paidOut?: boolean;
  /** Votes before the demo viewer's own. */
  votes: number;
  /** Reblogs before the demo viewer's own; card variant (posts) only. */
  reblogs?: number;
};

/** A working action bar: heart, save and vote toggle; tip and share show a toast. Snaps get the quiet look, as SnapActions does. */
export function ActionBarDemo({ variant, likes, replies, amount, paidOut, votes, reblogs }: ActionBarDemoProps) {
  const t = useTranslations("DevUi.toasts");
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reblogged, setReblogged] = useState(false);
  const [vote, setVote] = useState<VoteDirection | null>(null);
  const toggleVote = (direction: VoteDirection) => setVote((current) => (current === direction ? null : direction));
  const likers = useDemoLikers(likes, liked);
  const rebloggers = useDemoRebloggers(reblogs ?? 0, reblogged, "ready");
  const count = votes + (vote ? 1 : 0);
  const voters = useDemoVoters(amount, 14_990, paidOut ?? false, count);
  return (
    <ActionBar
      variant={variant}
      like={{ liked, count: likes + (liked ? 1 : 0), onToggle: () => setLiked((value) => !value), ...likers }}
      replies={{ count: replies, onReply: () => toast(t("reply")) }}
      vote={{ amount, count, paidOut, vote, onUpvote: () => toggleVote("up"), onDownvote: () => toggleVote("down"), ...voters }}
      reblog={reblogs === undefined ? null : { reblogged, count: reblogs + (reblogged ? 1 : 0), onToggle: () => setReblogged((value) => !value), ...rebloggers }}
      crossPost={variant === "card" ? { onOpen: () => toast(t("crossPost")), dialog: null } : undefined}
      onTip={() => toast(t("tip"))}
      save={{ saved, onToggle: () => setSaved((value) => !value) }}
      onShare={() => toast(t("share"))}
      quiet={variant === "snap"}
    />
  );
}

/** The cross-post dialog over a sample post; its check refuses ("already cross-posted"), so nothing is ever sent. */
export function CrossPostDialogDemo({ post }: { post: CrossPostTarget }) {
  const s = useTranslations("DevUi.sample");
  const [open, setOpen] = useState(false);
  const deps = { check: async () => ({ success: true as const, data: { problem: "already-cross-posted" as const } }) };
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {s("openCrossPost")}
      </Button>
      {open ? <CrossPostDialog post={post} open onOpenChange={setOpen} deps={deps} /> : null}
    </>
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

/**
 * A list that loads by itself as its end comes within reach: three pages, then a failed read (the
 * button says "Try again"; nothing more loads until it is pressed), then the rest and the end note.
 */
export function LoadMoreDemo() {
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const failedOnce = useRef(false);
  const loadMore = () =>
    new Promise<LoadOutcome>((resolve) => {
      setLoading(true);
      window.setTimeout(() => {
        setLoading(false);
        if (pages === 4 && !failedOnce.current) {
          failedOnce.current = true;
          resolve("failed");
          return;
        }
        setPages((value) => value + 1);
        resolve("loaded");
      }, FAKE_BROADCAST_MS);
    });
  return (
    <div className="flex flex-col gap-2" data-demo="auto-load">
      {Array.from({ length: pages * 3 }, (_, index) => (
        <div key={index} className="h-20 rounded-lg border border-border bg-card" />
      ))}
      <LoadMore onLoadMore={loadMore} loading={loading} done={pages >= 6} />
    </div>
  );
}

/** The shared fold row, as a thread uses it for comments by muted accounts. */
export function FoldRowDemo() {
  const t = useTranslations("Comments");
  const [expanded, setExpanded] = useState(false);
  return <FoldRow label={t(expanded ? "mutedShown" : "mutedHidden", { count: 2 })} expanded={expanded} onToggle={() => setExpanded(!expanded)} />;
}

/** A sample voter for the estimate: a full vote is worth about $2.00. */
const DEMO_POWER: VotePower = { upMana: 8.7e13, upMax: 1e14, downMana: 2.5e13, downMax: 2.5e13, rcPercent: 92, reserveRate: 10, hbdPerRshare: 1.15e-12, asOf: "" };

/** The vote badge with its weight control, wired to demo state: an arrow opens the control; its button votes. */
export function VoteWeightDemo({
  amount,
  size = "md",
  initial = null,
}: {
  amount: string;
  size?: "md" | "sm";
  initial?: { direction: VoteDirection; percent: number } | null;
}) {
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<VoteDirection>("up");
  const [percents, setPercents] = useState({ up: 50, down: 100 });
  const [vote, setVote] = useState(initial);
  const sliderRef = useRef<HTMLInputElement>(null);
  const percent = percents[direction];
  const estimate = estimateVoteMilliHbd(DEMO_POWER, percentToWeight(percent, direction));
  const show = (dir: VoteDirection) => {
    setDirection(dir);
    if (vote?.direction === dir) setPercents((current) => ({ ...current, [dir]: vote.percent }));
    setOpen(true);
  };
  return (
    <VoteBadge
      amount={amount}
      size={size}
      vote={vote?.direction ?? null}
      votePercent={vote?.percent ?? null}
      onUpvote={() => show("up")}
      onDownvote={() => show("down")}
      weightOpen={open}
      onWeightOpenChange={setOpen}
      weightFocus={sliderRef}
      weightPanel={
        <VoteWeightPanel
          sliderRef={sliderRef}
          direction={direction}
          onDirectionChange={setDirection}
          percent={percent}
          onPercentChange={(value) => setPercents((current) => ({ ...current, [direction]: value }))}
          estimate={formatPayout(BigInt(Math.abs(estimate)), "en")}
          manaPercent={direction === "up" ? manaPercent(DEMO_POWER.upMana, DEMO_POWER.upMax) : manaPercent(DEMO_POWER.downMana, DEMO_POWER.downMax)}
          currentPercent={vote?.direction === direction ? vote.percent : null}
          onVote={() => {
            setVote({ direction, percent });
            setOpen(false);
          }}
          onRemove={() => {
            setVote(null);
            setOpen(false);
          }}
        />
      }
    />
  );
}

/** 137 sample votes on a $14.99 post, three of them downvotes; "demo-viewer" is the viewer. */
const DEMO_REFERENCE = "2026-12-23T12:00:00.000Z";
const DEMO_VOTERS: Voter[] = Array.from({ length: 137 }, (_, i) => {
  const down = i === 6 || i === 41 || i === 90;
  const weight = (down ? -1 : 1) * [10000, 5000, 2500, 10000, 7500, 1000][i % 6];
  const rshares = Math.round((down ? -1 : 1) * 4.2e12 * Math.pow(0.93, i));
  return { voter: toUserRef(i === 17 ? "demo-viewer" : `voter-${String(i + 1).padStart(3, "0")}`), weight, rshares, votedAt: new Date(Date.parse(DEMO_REFERENCE) - ((i * 7919) % 6000) * 60_000).toISOString() };
});
const DEMO_NET_RSHARES = DEMO_VOTERS.reduce((sum, { rshares }) => sum + rshares, 0);
/** Sample likers, newest first. */
const DEMO_LIKERS: Liker[] = Array.from({ length: 140 }, (_, i) => ({
  liker: toUserRef(`liker-${String(i + 1).padStart(3, "0")}`),
  likedAt: new Date(Date.parse(DEMO_REFERENCE) - (i * i * 3 + i * 11) * 60_000).toISOString(),
}));

/** The vote badge with the voters list behind its amount, paging through the sample votes locally. */
export function VotersDemo({ amount, milliHbd, paidOut = false, size = "md", status = "ready" }: { amount: string; milliHbd: number; paidOut?: boolean; size?: "md" | "sm"; status?: "ready" | "loading" | "error" }) {
  const voters = useDemoVoters(amount, milliHbd, paidOut, DEMO_VOTERS.length, status);
  return (
    <VoteBadge
      amount={amount}
      count={DEMO_VOTERS.length}
      size={size}
      paidOut={paidOut}
      vote={paidOut ? null : "up"}
      votePercent={paidOut ? null : 50}
      onUpvote={() => undefined}
      onDownvote={() => undefined}
      {...voters}
    />
  );
}

/** The voters list of a demo badge: the sample votes (the first `count`, at most all), sorted and paged locally. */
function useDemoVoters(amount: string, milliHbd: number, paidOut: boolean, count: number, status: "ready" | "loading" | "error" = "ready") {
  const t = useTranslations("Vote.voters");
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<VoterSort>("value");
  const [shown, setShown] = useState(VOTERS_PAGE_SIZE);
  const sample = DEMO_VOTERS.slice(0, count);
  const ordered = [...sample].sort((a, b) => (sort === "value" ? Math.abs(b.rshares) - Math.abs(a.rshares) : b.votedAt.localeCompare(a.votedAt)));
  const mine = sample.find(({ voter }) => voter.name === "demo-viewer") ?? null;
  return {
    votersOpen: open,
    onVotersOpenChange: setOpen,
    votersTitle: t(paidOut ? "titlePaidCount" : "titleCount", { count, amount }),
    votersLabel: t(paidOut ? "openPaidCount" : "openCount", { count, amount }),
    votersPanel: (
      <VotersPanel
        voters={pinVoter(ordered.slice(0, shown), mine)}
        viewer="demo-viewer"
        netRshares={DEMO_NET_RSHARES}
        payoutMilliHbd={milliHbd}
        sort={sort}
        onSortChange={(next) => {
          setSort(next);
          setShown(VOTERS_PAGE_SIZE);
        }}
        status={status}
        hasMore={shown < ordered.length}
        onMore={() => setShown((current) => current + VOTERS_PAGE_SIZE)}
        onRetry={() => undefined}
        reference={DEMO_REFERENCE}
      />
    ),
  };
}

/** The markdown composer with demo state: a comment, an inline reply or an edit; empty, with text, or with an error; `variant` post for the full tool set. */
export function ComposerDemo({
  initial = "",
  error = null,
  mode = "comment",
  name = "",
  variant = "comment",
}: {
  initial?: string;
  error?: string | null;
  mode?: "comment" | "reply" | "edit";
  name?: string;
  variant?: "comment" | "post";
}) {
  const t = useTranslations("Composer");
  const toasts = useTranslations("DevUi.toasts");
  const [value, setValue] = useState(initial);
  return (
    <MarkdownComposer
      value={value}
      onChange={setValue}
      onSubmit={() => toast(toasts("reply"))}
      onCancel={() => setValue("")}
      submitLabel={mode === "edit" ? t("submitEdit") : t("submitReply")}
      placeholder={mode === "comment" ? t("placeholderPost") : t("placeholderReply", { name })}
      label={mode === "edit" ? t("labelEdit") : mode === "reply" ? t("labelReply", { name }) : t("labelPost")}
      error={error}
      variant={variant}
    />
  );
}

/** The suggestion list as the composer shows it under "@er" (static: the second option highlighted). */
export function SuggestionListDemo({ names }: { names: string[] }) {
  const t = useTranslations("Composer.suggest");
  const [active, setActive] = useState(1);
  return (
    <div className="relative h-32">
      <SuggestionList
        id="demo-suggestions"
        label={t("people")}
        active={active}
        onPick={setActive}
        style={{ top: 0, left: 0 }}
        items={names.map((name) => ({
          key: name,
          content: (
            <>
              <UserAvatar user={toUserRef(name)} size="xs" decorative />
              <span className="font-medium">@{name}</span>
            </>
          ),
        }))}
      />
    </div>
  );
}

/** The composer's formatting bar on its own (a tool press shows a toast instead of editing). */
export function ComposerToolbarDemo({ set }: { set: ToolSet }) {
  const toasts = useTranslations("DevUi.toasts");
  return <ComposerToolbar set={set} disabled={false} mac={false} onAction={() => toast(toasts("reply"))} />;
}

/**
 * Create post's community picker ("No community" first) with a given number of joined communities (A to Z, the list scrolls),
 * still loading (undefined), or none (0); typing searches all. `snap`: the snap composer's compact chip (its own "No community"
 * line; the note in the list once a community is chosen), starting on `initial` if given.
 */
export function JoinedCommunitiesPickerDemo({
  account,
  joined,
  snap = false,
  required = false,
  initial = null,
}: {
  account: string;
  joined: number | undefined;
  snap?: boolean;
  required?: boolean;
  initial?: CommunityRef | null;
}) {
  const s = useTranslations("DevUi.sample");
  const composer = useTranslations("Snaps.composer");
  const post = useTranslations("PostComposer");
  const [value, setValue] = useState<CommunityRef | null>(initial);
  const topics = s("pickerTopics").split("|");
  // Made-up communities, newest subscription first (as the joined store delivers them), not by title.
  const communities: CommunitySummary[] | undefined =
    joined === undefined
      ? undefined
      : Array.from({ length: joined }, (_, index) => ({
          ...toCommunityRef(`hive-${100001 + index}`, s("pickerCommunity", { topic: topics[index % topics.length], n: Math.floor(index / topics.length) + 1 })),
          subscribers: 5000 - index * 100,
        }));
  const none = snap ? { label: composer("noCommunity"), detail: composer("noCommunityDetail") } : { label: post("noCommunity"), detail: post("noCommunityDetail") };
  const label = snap ? composer("community") : post("community");
  return required ? (
    <CommunityPicker account={account} joined={communities} required value={value} onChange={setValue} aria-label={label} />
  ) : (
    <CommunityPicker
      account={account}
      joined={communities}
      none={none}
      value={value}
      onChange={setValue}
      aria-label={label}
      compact={snap ? { label: (name) => composer("communityChip", { name }), note: value ? composer("destination", { app: s("composerApp") }) : null } : undefined}
    />
  );
}

/**
 * The snap composer's text field: the always-visible character counter, over the limit (posting
 * refused), and the community chip beside Snap (`community`: the chip's starting choice).
 */
export function SnapComposerDemo({ initial = "", account, community = null }: { initial?: string; account: string; community?: CommunityRef | null }) {
  const t = useTranslations("Snaps.composer");
  const toasts = useTranslations("DevUi.toasts");
  const [value, setValue] = useState(initial);
  return (
    <MarkdownComposer
      value={value}
      onChange={setValue}
      onSubmit={() => toast(toasts("reply"))}
      submitLabel={t("submit")}
      placeholder={t("placeholder")}
      label={t("label")}
      characterLimit={SNAP_CHARACTER_LIMIT}
      besideSubmit={<JoinedCommunitiesPickerDemo account={account} joined={6} snap initial={community} />}
    />
  );
}

/** A drafts server for the demos: answers `outcome` to every save after a short wait, lists `templates`; nothing leaves the browser. */
function demoDraftServer(outcome: "saved" | "device" | "full", templates: Draft[]): DraftServer {
  const wait = () => new Promise((resolve) => setTimeout(resolve, 700));
  return {
    save: async () => {
      await wait();
      if (outcome === "saved") return { success: true, data: { updatedAt: new Date().toISOString() } };
      return { success: false, error: outcome === "full" ? "full" : "failed" };
    },
    load: async (id) => ({ success: true, data: templates.find((template) => template.id === id) ?? null }),
    remove: async () => ({ success: true, data: undefined }),
    list: async (kind) => {
      await wait();
      return { success: true, data: kind === "template" ? templates.map(draftSummaryOf) : [] };
    },
  };
}

/**
 * Create post with its drafts on a demo server (`outcome` for every save): type and the status line
 * says Saving…, then Draft saved (or kept on this device). Device copies go under the demo account.
 */
export function PostComposerDemo({
  account,
  community,
  outcome = "saved",
  templates = [],
}: {
  account: string;
  community: CommunityRef | null;
  outcome?: "saved" | "device" | "full";
  /** What Templates → Start from a template lists. */
  templates?: Draft[];
}) {
  const [server] = useState(() => demoDraftServer(outcome, templates));
  return <PostComposer mode="create" account={account} community={community} draftServer={server} />;
}

/** The composer's auto-save line in each state. */
export function DraftSaveStatusDemo() {
  return (
    <div className="flex flex-col gap-1">
      {(["saving", "saved", "device", "full"] as const).map((status) => (
        <DraftSaveStatusLine key={status} status={status} />
      ))}
    </div>
  );
}

/** The drafts or templates list (Delete asks, Rename for templates; both succeed after a short wait); empty with `drafts` []. */
export function DraftListDemo({ drafts, reference, kind = "draft" }: { drafts: DraftSummary[]; reference: string; kind?: DraftKind }) {
  const done = async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { success: true as const, data: undefined };
  };
  return <DraftList initial={drafts} reference={reference} kind={kind} remove={done} rename={done} />;
}

/** The author's comment menu (Edit, Delete; Delete disabled with the reason when the chain would refuse). */
export function OwnerMenuDemo({ name, canDelete }: { name: string; canDelete: boolean }) {
  const toasts = useTranslations("DevUi.toasts");
  return <CommentOwnerMenu name={name} canDelete={canDelete} onEdit={() => toast(toasts("reply"))} onDelete={() => toast(toasts("reply"))} />;
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The snap page as its author sees it, with stand-ins for the chain (nothing is read or sent): the
 * "more" menu has Edit then Delete; Edit opens the editor in place with `source`, Save "broadcasts"
 * for a moment and the snap shows the new text and "edited".
 */
export function SnapEditDemo({ snap, source }: { snap: SnapDetailDto; source: string }) {
  const viewer = useDemoViewer(snap.author.name);
  const [deps] = useState(() => ({
    load: async () => ({ success: true as const, data: { parentAuthor: "peak.snaps", parentPermlink: "snap-container-1", body: source, metadata: "{}" } }),
    send: async () => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      return { ok: true as const, value: { txId: "0".repeat(40), recorded: true } };
    },
    render: async (body: string) => `<p>${escapeHtml(body)}</p>`,
  }));
  return (
    <SessionProvider viewerPromise={viewer}>
      <SnapDetail snap={snap} repliesId="snap-edit-demo-replies" editDeps={deps} />
    </SessionProvider>
  );
}

/** Follow / Join in every state; a press flips it after a fake broadcast. */
export function RelationDemo({ on: initiallyOn, offLabel, onLabel, variant }: { on: boolean; offLabel: string; onLabel: string; variant?: "primary" | "secondary" }) {
  const [on, setOn] = useState(initiallyOn);
  const [pending, setPending] = useState(false);
  return (
    <RelationToggleButton
      on={on}
      pending={pending}
      offLabel={offLabel}
      onLabel={onLabel}
      variant={variant}
      size="sm"
      onClick={() => {
        setOn((value) => !value);
        setPending(true);
        window.setTimeout(() => setPending(false), FAKE_BROADCAST_MS);
      }}
    />
  );
}

/** The slider primitive. */
export function SliderDemo({ label }: { label: string }) {
  const [value, setValue] = useState(40);
  return (
    <div className="flex w-72 items-center gap-3">
      <Slider value={value} onValueChange={setValue} label={label} />
      <span className="w-10 text-sm tabular-nums">{value}</span>
    </div>
  );
}

/** Post tags as chips, normalised by the one tag normaliser; refused text says why. */
export function TagsDemo({ initial = [] }: { initial?: string[] }) {
  const t = useTranslations("PostComposer");
  const [tags, setTags] = useState(initial);
  return (
    <TagsField
      label={t("tags")}
      hint={t("tagsHintBlog", { max: 10 })}
      placeholder={t("tagsPlaceholder")}
      values={tags}
      onChange={setTags}
      max={10}
      removeLabel={(tag) => t("removeTag", { tag })}
      parse={(text) => {
        const parsed = parsePostTag(text);
        if (parsed === null) return null;
        return parsed.ok ? { ok: true, value: parsed.tag } : { ok: false, message: t(`tagProblems.${parsed.problem}`, { max: MAX_TAG_LENGTH }) };
      }}
    />
  );
}

/** Settings → Content with a demo action: the switch answers at once, nothing is stored. */
export function ContentSettingsDemo({ hideAutomated }: { hideAutomated: boolean }) {
  return <ContentSettings initial={{ hideAutomated, locale: null }} actions={{ save: async () => ({ success: true }) }} />;
}

/** Settings → Privacy with demo actions: the switch and "Clear" answer at once, nothing is stored. */
export function ReadingPrivacyDemo({ initial }: { initial: boolean }) {
  return <ReadingPrivacySettings initial={initial} actions={{ save: async () => ({ success: true }), clear: async () => ({ success: true }) }} />;
}

/**
 * Its children as a sample logged-in viewer sees them, for this demo only (no session exists): the
 * top bar's logged-in corner (Alerts, the avatar menu).
 */
export function LoggedInDemo({ account, children }: { account: string; children: ReactNode }) {
  const viewer = useDemoViewer(account);
  return <SessionProvider viewerPromise={viewer}>{children}</SessionProvider>;
}

/**
 * Image upload in the composer with a stand-in for the upload route (nothing is sent anywhere) and a
 * sample logged-in viewer for this demo only (no session exists): pick, paste or drop an image; it
 * "uploads" for `delayMs`, then becomes `url`, or fails with `error`.
 */
export function ComposerUploadDemo({ account, url, error = null, delayMs = 4000 }: { account: string; url: string; error?: ImageUploadError | null; delayMs?: number }) {
  const viewer = useDemoViewer(account);
  const upload = demoUpload(url, error, delayMs);
  return (
    <SessionProvider viewerPromise={viewer}>
      <UploadComposer upload={upload} />
    </SessionProvider>
  );
}

function UploadComposer({ upload }: { upload: (file: File) => Promise<ImageUploadResult> }) {
  const t = useTranslations("Composer");
  const toasts = useTranslations("DevUi.toasts");
  const [value, setValue] = useState("");
  return (
    <MarkdownComposer
      value={value}
      onChange={setValue}
      onSubmit={() => toast(toasts("reply"))}
      submitLabel={t("submitReply")}
      placeholder={t("placeholderPost")}
      label={t("labelPost")}
      uploadImage={upload}
    />
  );
}

/** One state of the composer's video row, frozen (its buttons do nothing). */
export function VideoUploadRowDemo({ mode, state, thumbnail = { status: "none" } }: { mode: VideoUploadMode; state: VideoUploadPhase; thumbnail?: VideoThumbnailState }) {
  const nothing = () => undefined;
  return <VideoUploadRow view={{ mode, state, thumbnail, fileName: mode === "short" ? "VID_20261224_1201.mp4" : "trip-to-the-coast.mov" }} onCancel={nothing} onRetry={nothing} onRemove={nothing} onChangeThumbnail={nothing} />;
}

/**
 * Video upload in the composer with stand-ins for our server and 3Speak (nothing is sent anywhere;
 * the file is only read on this device for its length, shape and poster frame): pick a video; it
 * "uploads" in 10 steps of 0.6 s, the third dropping once to show the reconnect, then the post can be
 * sent. The poster frame "uploads" for 1 s and becomes `thumbnail`.
 */
export function VideoComposerDemo({ account, mode, thumbnail }: { account: string; mode: VideoUploadMode; thumbnail: string }) {
  const viewer = useDemoViewer(account, { videoUploadOffered: true });
  return (
    <SessionProvider viewerPromise={viewer}>
      <VideoComposer mode={mode} thumbnail={thumbnail} />
    </SessionProvider>
  );
}

const demoVideoDeps = (thumbnail: string): VideoUploadDeps => {
  const steps = 10;
  let dropped = false;
  const wait = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  return {
    request: async (mode) => ({ success: true, data: { token: "demo", host: "https://demo.invalid", asset: "demo-asset", embedUrl: "", mode, maxBytes: 1 << 30 } }),
    confirm: async () => ({ success: true, data: undefined }),
    cancel: async () => ({ success: true, data: undefined }),
    probe: probeVideo,
    uploadImage: (file) => demoUpload(thumbnail, null, 1000)(file),
    transport: {
      post: async (url, form, signal): Promise<PostOutcome> => {
        const path = new URL(url).pathname;
        if (path.endsWith("/create")) return { kind: "answer", status: 200, body: { sessionId: "s", chunkSize: Math.ceil(Number(form.get("size")) / steps) || 1, totalChunks: steps, received: [], permlink: "demo-asset" } };
        if (path.endsWith("/finish")) return { kind: "answer", status: 200, body: { success: true, permlink: "demo-asset" } };
        if (path.endsWith("/status")) return { kind: "answer", status: 200, body: { received: [] } };
        await wait(600, signal);
        if (signal.aborted) return { kind: "aborted" };
        if (form.get("index") === "2" && !dropped) {
          dropped = true;
          return { kind: "network" };
        }
        return { kind: "answer", status: 200, body: {} };
      },
      sleep: (ms, signal) => wait(Math.min(ms, 1500), signal),
      online: async () => undefined,
      weakLink: () => false,
    },
  };
};

function VideoComposer({ mode, thumbnail }: { mode: VideoUploadMode; thumbnail: string }) {
  const t = useTranslations("Composer");
  const toasts = useTranslations("DevUi.toasts");
  const [value, setValue] = useState("");
  const [deps] = useState(() => demoVideoDeps(thumbnail));
  const video = useVideoUpload(mode, deps);
  return (
    <MarkdownComposer
      value={value}
      onChange={setValue}
      onSubmit={() => toast(toasts("reply"))}
      submitLabel={t("submitReply")}
      placeholder={t("placeholderPost")}
      label={t("labelPost")}
      variant={mode === "short" ? "comment" : "post"}
      video={video}
    />
  );
}

/** A sample logged-in viewer for one demo only (no session exists). */
function useDemoViewer(account: string, offers: { videoUploadOffered?: boolean } = {}) {
  const [viewer] = useState(() =>
    Promise.resolve({
      ...NO_VIEWER,
      ...offers,
      session: { account, user: toUserRef(account), method: "wallet" as const, signing: "wallet" as const, signingState: "wallet-login" as const, provider: "keychain" as const, custodial: false },
    }),
  );
  return viewer;
}

/** A stand-in for the upload route: "uploads" for `delayMs`, then becomes `url` or fails with `error`. */
const demoUpload =
  (url: string, error: ImageUploadError | null, delayMs: number) =>
  (file: File): Promise<ImageUploadResult> =>
    new Promise((resolve) => {
      void file;
      setTimeout(() => resolve(error ? { ok: false, error } : { ok: true, url }), delayMs);
    });

/**
 * The profile editor with stand-ins for the chain read, the posting switch and the upload (nothing
 * is sent anywhere): Save "sends" for a moment and says so in a toast. With `brokenMetadata` the
 * account's metadata is not JSON, so Save asks before replacing it.
 */
export function ProfileEditDemo({ profile, imageUrl, brokenMetadata = false }: { profile: EditableProfile; imageUrl: string; brokenMetadata?: boolean }) {
  const viewer = useDemoViewer(profile.account);
  const toasts = useTranslations("DevUi.toasts");
  const initial = brokenMetadata ? { ...profile, base: "{not json", baseValid: false } : profile;
  const deps: Partial<ProfileEditDeps> = {
    read: async () => ({ success: true, data: initial }),
    send: async () => {
      await pause(1200);
      return { ok: true, value: { txId: "0".repeat(40), recorded: true } };
    },
    check: async () => ({ success: true, data: { updated: true } }),
    wait: () => pause(300),
    upload: demoUpload(imageUrl, null, 1500),
    done: () => toast(toasts("profileSaved")),
  };
  return (
    <SessionProvider viewerPromise={viewer}>
      <ProfileEditForm initial={initial} deps={deps} />
    </SessionProvider>
  );
}

/** A demo delay. */
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Stand-ins for the new account Server Actions: "taken" is taken; asking queues at position 4. */
const DEMO_CREATION_DEPS: CreateAccountDeps = {
  status: async () => ({ success: true, data: { kind: "created", account: "newbie" } }),
  check: async ({ name }) => {
    await pause(400);
    return { success: true, data: name === "taken" ? { available: false, reason: "taken" } : { available: true, name } };
  },
  request: async ({ name }) => {
    await pause(600);
    return { success: true, data: { kind: "queued", account: name, state: "waiting", position: 4, wait: { kind: "days", days: 3 }, requestedAt: SAMPLE_REQUESTED_AT } };
  },
  cancel: async () => ({ success: true, data: { kind: "eligible" } }),
  confirm: async () => ({ success: true, data: undefined }),
  refresh: async () => ({ success: false, error: "demo" }),
};
const SAMPLE_REQUESTED_AT = "2026-12-23T10:00:00.000Z";

/** The new account panel in one state, with demo actions (nothing is asked of the server). */
export function CreateAccountDemo({ initial }: { initial: CreationStatus }) {
  return <CreateAccountPanel initial={initial} recentSignIn deps={DEMO_CREATION_DEPS} />;
}

/** The resource bars at fixed levels (the live ones are the viewer's own): normal 87.42 / 63.10 and low 12 / 8. */
const MANA_SAMPLES: { name: string; levels: ManaLevels }[] = [
  { name: "normal", levels: { voting: { percent: 87.42, secondsToFull: 0.1258 * MANA_REGENERATION_SECONDS }, rc: { percent: 63.1, secondsToFull: 0.369 * MANA_REGENERATION_SECONDS } } },
  { name: "low", levels: { voting: { percent: 12, secondsToFull: 0.88 * MANA_REGENERATION_SECONDS }, rc: { percent: 8, secondsToFull: 0.92 * MANA_REGENERATION_SECONDS } } },
];

export function ManaBarsDemo() {
  const t = useTranslations("DevUi.labels");
  const s = useTranslations("DevUi.sample");
  return MANA_SAMPLES.map(({ name, levels }) => (
    <div key={name} data-demo={`mana-${name}`} className="flex items-start gap-6">
      <Tooltip>
        <TooltipTrigger render={<Button variant="ghost" size="icon" className="relative" label={t("accountMenu")} />}>
          <AccountAvatar user={toUserRef(s("postAuthor"))} levels={levels} />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <ManaTooltipText levels={levels} />
        </TooltipContent>
      </Tooltip>
      <div className="w-56 rounded-lg border border-border bg-popover p-1 shadow-popup">
        <ManaSummary levels={levels} />
      </div>
    </div>
  ));
}

/**
 * The top of the post page and the snap page as their author sees them (a sample viewer for this
 * demo only): the meta line with the owner's Edit and "more" on the same centre line.
 */
export function OwnContentHeaderDemo({ posts, snap, reference }: { posts: PostSummary[]; snap: SnapSummary; reference: string }) {
  return (
    <LoggedInDemo account={snap.author.name}>
      <div className="flex flex-col gap-4">
        {posts.map((post) => (
          <Card key={post.id} as="article" padding="lg" flushOnPhone data-demo="own-post-header">
            <ContentHeader actions={<PostOwnerActions author={post.author.name} permlink={post.permlink} />}>
              <PostMeta post={post} reference={reference} />
            </ContentHeader>
            <PageTitle>{post.title}</PageTitle>
          </Card>
        ))}
        <Card as="article" padding="lg" flushOnPhone data-demo="own-snap-header">
          <div className="flex gap-3 max-sm:gap-2.5">
            <UserAvatar user={snap.author} size="lg" decorative />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <ContentHeader actions={<ContentDeleteMenu kind="snap" author={snap.author.name} permlink={snap.permlink} afterDelete={routes.snaps()} />}>
                <SnapMeta snap={snap} reference={reference} />
              </ContentHeader>
            </div>
          </div>
        </Card>
      </div>
    </LoggedInDemo>
  );
}
