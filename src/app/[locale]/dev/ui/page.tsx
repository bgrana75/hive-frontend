import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { AccountMenu } from "@/components/auth/account-menu";
import { AppAuthorityPanel } from "@/components/auth/app-authority-panel";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { AccountKeysCard } from "@/components/account-creation/account-keys-card";
import { GoogleSteps } from "@/components/auth/google-steps";
import { LoginPanelDemo } from "@/components/auth/login-panel-demo";
import { LoginProgress } from "@/components/auth/login-panel";
import { CommentThreadSkeleton } from "@/components/comment/comment-thread-skeleton";
import { CommentList } from "@/components/comment/comment-thread";
import { CommunityAboutCards, CommunityAboutPanel } from "@/components/community/community-about";
import { CommunityAboutCard } from "@/components/community/community-about-card";
import { CommunityHeader } from "@/components/community/community-header";
import { CommunityRows } from "@/components/community/community-row";
import { JoinedCommunitiesNavView, YourCommunitiesCardView } from "@/components/community/joined-communities";
import { ActionBar } from "@/components/content/action-bar";
import { ContentImage } from "@/components/content/content-image";
import { HiddenContent } from "@/components/content/hidden-content";
import { RenderedBody } from "@/components/content/rendered-body";
import { CheckboxField, SwitchField } from "@/components/form/choice-field";
import { RadioGroupField } from "@/components/form/radio-group-field";
import { SelectField } from "@/components/form/select-field";
import { TextField } from "@/components/form/text-field";
import { TextareaField } from "@/components/form/textarea-field";
import { LegalLinks, LegalNote } from "@/components/legal/legal-links";
import { LanguageSettings } from "@/components/locale/language-settings";
import { FollowingFeedEmpty } from "@/components/post/following-feed-empty";
import { CaughtUpDivider } from "@/components/list/caught-up-divider";
import { RECENTLY_SEEN } from "@/domain/reading/recently-seen";
import { ForYouFeedEmpty } from "@/components/post/for-you-feed-empty";
import { ForYouNotice } from "@/components/post/for-you-notice";
import { PostCard } from "@/components/post/post-card";
import { PostWatch } from "@/components/post/post-watch";
import { PostCardSkeleton } from "@/components/post/post-card-skeleton";
import { FeedSkeleton } from "@/components/post/post-feed-skeleton";
import { PostWatchSkeleton } from "@/components/post/post-watch-skeleton";
import { PostViewSwitch } from "@/components/post/post-view-switch";
import { PendingPostCard } from "@/components/post/pending-post";
import { DraftListSkeleton } from "@/components/draft/draft-list-skeleton";
import { PostComposer } from "@/components/post/post-composer";
import { PostDetailSkeleton } from "@/components/post/post-detail-skeleton";
import { PostPageHeader } from "@/components/post/post-page-header";
import { FeedTabRows, NewUsersWindowTabs, PostSortTabs } from "@/components/post/post-sort-tabs";
import { InstallDemo } from "@/components/pwa/install-demo";
import { SnapPageHeader } from "@/components/snap/snap-page-header";
import { SnapCard } from "@/components/snap/snap-card";
import { SnapList } from "@/components/snap/snap-list";

import { ShortsFeedSkeleton } from "@/components/video/shorts-feed-skeleton";
import { VideoCard, VideoGrid } from "@/components/video/video-card";
import { VideoGridSkeleton } from "@/components/video/video-grid-skeleton";
import { VideoViewTabs } from "@/components/video/video-view-tabs";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { TopicHeader } from "@/components/topic/topic-header";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { EmptyState } from "@/components/ui/empty";
import { ErrorState } from "@/components/ui/error-state";
import { NavProgressBar } from "@/components/shell/navigation-progress";
import * as Icons from "@/components/ui/icons";
import { NavList, NavListGroup, NavListItem, NavPill, NavPills, NavTab, NavTabs, TabBar, TabBarItem } from "@/components/ui/nav";
import { Pagination } from "@/components/ui/pagination";
import { RelativeTime } from "@/components/ui/relative-time";
import { SearchBox } from "@/components/ui/search-box";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ReputationDetails, ReputationScore } from "@/components/user/reputation-score";
import { ProfileEditSkeleton } from "@/components/user/profile-edit-skeleton";
import { ProfileFacts, ProfileFactsSkeleton } from "@/components/user/profile-facts";
import { amountOf } from "@/domain/wallet/wallet";
import { ProfileHeader, ProfileHeaderSkeleton } from "@/components/user/profile-header";
import { EditProfileButton } from "@/components/user/profile-owner-action";
import { ProfileBlogPosts, ProfilePostViewTabs, ProfileTabControls } from "@/components/user/profile-post-views";
import { ProfileTabs, ProfileTabsSkeleton } from "@/components/user/profile-tabs";
import { UserCard } from "@/components/user/user-card";
import { UserRows } from "@/components/user/user-row";
import { VoteBadge } from "@/components/vote/vote-badge";
import { VoteWeightSettings } from "@/components/vote/vote-weight-settings";
import { routes } from "@/config/routes";
import { SNAP_COMPOSE_CONTAINER } from "@/config/snaps";
import { communityRules, toCommunityRef, type CommunityExtras, type CommunityProfile } from "@/domain/community/community";
import { renderBody } from "@/domain/content/content-renderer";
import { cardGalleryOf } from "@/domain/post/post-gallery";
import { proxiedImageUrl } from "@/domain/media/media";
import { VIDEO_POSTS, type PostSummary } from "@/domain/post/post";
import { postVideoOf } from "@/domain/post/post-video";
import { pendingSnapSummary, type SnapSummary } from "@/domain/snap/snap";
import type { EditableProfile } from "@/domain/user/profile-edit";
import { toUserRef, type UserProfile } from "@/domain/user/user";
import { FundingCardSkeleton } from "@/components/governance/funding-card";
import { GovernanceDemo } from "@/components/governance/governance-demo";
import { GovernanceViewerProvider } from "@/components/governance/governance-viewer";
import { ProposalList, ProposalListSkeleton, ProposalTabs } from "@/components/governance/proposal-list";
import { WitnessList, WitnessListSkeleton } from "@/components/governance/witness-list";
import { TipButton } from "@/components/wallet/tip-button";
import { WalletApprovalCard } from "@/components/wallet/wallet-approval";
import { WalletDemo } from "@/components/wallet/wallet-demo";
import { WalletHistory, WalletHistoryError } from "@/components/wallet/wallet-history";
import { WalletHistorySkeleton } from "@/components/wallet/wallet-history-skeleton";
import { WalletOverviewSkeleton } from "@/components/wallet/wallet-overview";
import { QrCode } from "@/components/ui/qr-code";

import { sampleThread } from "./thread-sample";
import { CONTENT_SAMPLE, SNAP_LINK_SAMPLE, SNAP_LONG_PICTURE_SAMPLE, SNAP_LONG_SAMPLE, SNAP_PICTURE_SAMPLE, SNAP_SHORT_SAMPLE, SNAP_WRAPPED_SAMPLE, VIDEO_SAMPLE } from "./content-sample";
import { SHORTS_SAMPLE_PAGE } from "./shorts-sample";
import { VIDEO_SAMPLE_NO_STILL, VIDEO_SAMPLE_NOW, VIDEO_SAMPLES, WATCH_SAMPLE } from "./video-sample";
import { SAMPLE_FUNDING, sampleProposalPage, sampleWitnessPage } from "./governance-sample";
import { sampleHistory, sampleWallet } from "./wallet-sample";
import {
  AlertsBadgesDemo,
  NotificationSettingsDemo,
  NotificationsDemo,
  NotificationsEmptyDemo,
  NotificationsErrorDemo,
  NotificationsLoadingDemo,
  NotificationsUnavailableDemo,
} from "./notifications-demo";
import {
  ActionBarDemo,
  ComposerDemo,
  DraftListDemo,
  DraftSaveStatusDemo,
  PostComposerDemo,
  ComposerToolbarDemo,
  SuggestionListDemo,
  ComposerUploadDemo,
  VideoComposerDemo,
  VideoUploadRowDemo,
  CreateAccountDemo,
  ProfileEditDemo,
  SnapComposerDemo,
  SnapEditDemo,
  JoinedCommunitiesPickerDemo,
  CrossPostDialogDemo,
  DialogDemo,
  DropdownDemo,
  LikeDemo,
  ReblogDemo,
  FoldRowDemo,
  LoadMoreDemo,
  OwnerMenuDemo,
  ReadingPrivacyDemo,
  ContentSettingsDemo,
  RelationDemo,
  SliderDemo,
  TagsDemo,
  ToastDemo,
  TooltipDemo,
  ManaBarsDemo,
  OwnContentHeaderDemo,
  VotersDemo,
  VoteWeightDemo,
} from "./demos";
import { FreshListDemo } from "./interactions-demo";
import { IdentityDemo } from "./identity-demo";
import { ShortSlideDemo } from "./short-slide-demo";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** Fixed clock for the samples, so the page renders the same every time (labels go live after hydration). */
const SAMPLE_NOW = "2026-12-19T12:00:00.000Z";

/** A timeline snap from Waves, 14 hours old, through the real SnapCard. */
function sampleSnap(author: string, text: string): SnapSummary {
  const base = pendingSnapSummary({ author, permlink: "wave-sample", container: "ecency.waves", bodyHtml: `<p>${text}</p>` }, new Date("2026-12-18T22:00:00.000Z"));
  return { ...base, id: 1, replyCount: 3, likeCount: 12, payout: { paidOut: false, milliHbd: 420 } };
}

/** A snap from our own default container (no "via"), its body through the renderer's snap variant. */
function sampleRenderedSnap(author: string, permlink: string, id: number, body: string): SnapSummary {
  const base = pendingSnapSummary({ author, permlink, container: SNAP_COMPOSE_CONTAINER, bodyHtml: renderBody(body, { variant: "snap" }) }, new Date("2026-12-19T09:30:00.000Z"));
  return { ...base, id, replyCount: 5, likeCount: 48, payout: { paidOut: false, milliHbd: 1234 } };
}
const SAMPLE_CREATED = "2026-12-18T12:00:00.000Z";
const SAMPLE_OLDER = "2026-12-02T09:30:00.000Z";
const SAMPLE_IMAGE = "https://i.ecency.com/DQmb1Dypd4NLmUMUAh9xzfvp6gh7xEKpRQ1cT52hgMoGuM2/1000035056.jpg";
/** A second picture for the cover chooser demo (a real post's picture). */
const SAMPLE_IMAGE_2 = "https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image";
/** A post's pictures for the card gallery demo, the cover first (real Hive pictures). */
const GALLERY_SAMPLE = [
  SAMPLE_IMAGE,
  SAMPLE_IMAGE_2,
  "https://images.hive.blog/DQmVocHtY4zHQtJmUqKFD6Tvjk6kxxtL1N7K826S9xMYUNp/image",
  "https://i.ecency.com/DQmXAzBP5k5oLc6H5ambu1tKjwoVgfJS1R2kzGJHiAV6VeF/thumbnail_3.jpg",
  "https://images.3speak.tv/images/1798139061469-87c6975a8df5bea3.webp",
];

/** Card videos from real posts' `content.video_embed`, through the mapper's own rule (`postVideoOf`). */
const CARD_VIDEOS = {
  threeSpeak: postVideoOf("https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef"),
  threeSpeakStill: SAMPLE_IMAGE_2,
  youtube: postVideoOf("https://www.youtube.com/watch?v=yUeSDgCqxl0"),
  skatehive: postVideoOf("https://ipfs.skatehive.app/ipfs/bafybeicm6r2aifigrgu6fhkksfpq6sxydb5wksgfgkwivfjniqdpm6nyme"),
};

/** A Google-linked session the app account does not sign for yet (the steps' third step). */
const DEMO_SESSION = { method: "google", signing: "wallet", signingState: "no-authority", provider: null, custodial: false } as const;

/** The longest names the meta line must hold on one line (a 16-character account; a community title is free text, never translated). */
const META_LONG_AUTHOR = "photographylover";
const META_LONG_COMMUNITY = "Comunidade Brasileira de Fotografia de Rua e Paisagens Urbanas";

/** The action row's widths shown side by side: a 360 px phone's row, then the steps where actions join it. */
const ACTION_ROW_WIDTHS = [336, 480, 600, 704] as const;
const ACTION_ROW_WIDTH_CLASS: Record<(typeof ACTION_ROW_WIDTHS)[number], string> = { 336: "w-84", 480: "w-120", 600: "w-150", 704: "w-176 max-w-full" };

const ICON_NAMES = Object.keys(Icons).filter((name) => name.endsWith("Icon")) as (keyof typeof Icons)[];

const TOKENS = [
  ["background", "bg-background"],
  ["card", "bg-card"],
  ["foreground", "bg-foreground"],
  ["muted-foreground", "bg-muted-foreground"],
  ["border", "bg-border"],
  ["input", "bg-input"],
  ["accent", "bg-accent"],
  ["primary", "bg-primary"],
  ["like", "bg-like"],
  ["like-surface", "bg-like-surface"],
  ["brand", "bg-brand"],
  ["brand-muted", "bg-brand-muted"],
  ["section-posts", "bg-section-posts"],
  ["section-snaps", "bg-section-snaps"],
  ["section-videos", "bg-section-videos"],
  ["payout", "bg-payout"],
  ["destructive", "bg-destructive"],
] as const;

export default function DevUiPage() {
  const t = useTranslations("DevUi");
  const s = useTranslations("DevUi.sample");
  const g = useTranslations("Governance");
  const sidebar = useTranslations("Sidebar");
  const saved = useTranslations("Saved");
  const recentlySeen = useTranslations("RecentlySeen");
  const notInterested = useTranslations("NotInterested");
  const feed = useTranslations("Feed");
  const videos = useTranslations("Videos");
  const samplePost: PostSummary = {
    id: 1,
    author: toUserRef(s("postAuthor")),
    authorReputation: 72,
    permlink: "almost-winter",
    url: routes.post(s("postAuthor"), "almost-winter"),
    title: s("postTitle"),
    excerpt: s("postExcerpt"),
    thumbnailUrl: proxiedImageUrl(SAMPLE_IMAGE),
    community: toCommunityRef("hive-194913", s("community")),
    topic: null,
    createdAt: SAMPLE_CREATED,
    replyCount: 22,
    likeCount: 86,
    payout: { paidOut: false, milliHbd: 14_990 },
    mobileMedia: "image",
    video: null,
  };

  const sampleCommunity: CommunityProfile = {
    ...toCommunityRef("hive-194913", s("community")),
    subscribers: 26_267,
    activeAuthors: 175,
    about: s("communityAbout"),
    descriptionHtml: renderBody(s("communityDescription"), { variant: "comment" }),
    lang: "en",
    createdAt: "2020-02-12T10:00:00.000Z",
  };
  const sampleCommunityExtras = Promise.resolve<CommunityExtras>({
    rules: communityRules(s("communityRules")),
    team: [
      { user: toUserRef("hive-194913"), role: "owner", title: null },
      { user: toUserRef(s("postAuthor")), role: "admin", title: null },
      { user: toUserRef(s("commentAuthor")), role: "mod", title: s("flair") },
    ],
    pinned: [],
  });
  const sampleProfile: UserProfile = {
    ...toUserRef(s("postAuthor")),
    displayName: s("profileName"),
    reputation: 72,
    about: s("profileAbout"),
    coverUrl: proxiedImageUrl(SAMPLE_IMAGE),
    location: s("profileLocation"),
    website: { href: "https://example.com/", label: "example.com" },
    joinedAt: "2017-06-02T10:00:00.000Z",
    followers: 12_480,
    following: 312,
    postCount: 4_812,
    ownHp: amountOf(BigInt(12_436_512), "HP"),
  };
  const sampleEditableProfile: EditableProfile = {
    account: s("postAuthor"),
    fields: {
      name: s("profileName"),
      about: s("profileAbout"),
      location: s("profileLocation"),
      website: "https://example.com/",
      profileImage: "",
      coverImage: SAMPLE_IMAGE,
    },
    base: "{}",
    baseValid: true,
  };
  const joinedSample = [
    { ...toCommunityRef("hive-194913", s("community")), subscribers: 26_267 },
    { ...toCommunityRef("hive-140217", s("secondCommunity")), subscribers: 16_619 },
  ];
  // A longer list for the navigation's "Show all" (titles of real communities: user content, never translated).
  const joinedMany = [
    ...joinedSample,
    ...(
      [
        ["hive-167922", "LeoFinance"],
        ["hive-13323", "Splinterlands"],
        ["hive-174578", "OCD"],
        ["hive-120586", "Cine TV"],
        ["hive-148441", "GEMS"],
        ["hive-181335", "Threespeak"],
      ] as const
    ).map(([name, title]) => ({ ...toCommunityRef(name, title), subscribers: 10_000 })),
  ];

  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-10 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-4">
        <h1 className="text-[30px] leading-tight font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
        <ThemeSwitcher />
      </header>

      <Section title={t("sections.identity")} description={t("descriptions.identity")}>
        <IdentityDemo />
      </Section>

      <Section title={t("sections.composed")} description={t("descriptions.composed")}>
        <PostCard post={samplePost} reference={SAMPLE_NOW} />
        <div data-demo="post-card-gallery" className="contents">
          <PostCard post={{ ...samplePost, id: 5, images: cardGalleryOf(GALLERY_SAMPLE, null) }} reference={SAMPLE_NOW} />
        </div>
        <PostCard post={{ ...samplePost, id: 2, thumbnailUrl: null, mobileMedia: "excerpt", community: null, topic: { tag: "photography", url: routes.topic("photography") }, payout: { paidOut: true, milliHbd: 13_240 } }} reference={SAMPLE_NOW} />

        <Stack label={t("labels.snapTimeline")}>
          {/* The Snaps page's look: one surface, a row per snap, its section accent on the order tab. */}
          <div data-section="snaps" data-demo="snap-timeline" className="flex flex-col gap-3.5">
            <Tabs value="latest">
              <TabsList aria-label={t("labels.snapTimeline")}>
                <TabsTrigger value="latest" tone="section">
                  {t("labels.latest")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <SnapList label={t("labels.snapTimeline")}>
              <SnapCard snap={sampleSnap(s("snapAuthor"), s("snapText"))} reference={SAMPLE_NOW} />
              <SnapCard snap={{ ...sampleSnap("cryptocoinkb", s("commentA")), id: 2, permlink: "wave-sample-2" }} reference={SAMPLE_NOW} />
              <SnapCard snap={{ ...sampleSnap(s("postAuthor"), s("commentB")), id: 3, permlink: "wave-sample-3" }} reference={SAMPLE_NOW} />
            </SnapList>
          </div>
        </Stack>
        <Stack label={t("labels.snapDensity")}>
          <div data-section="snaps" data-demo="snap-density">
            <SnapList label={t("labels.snapDensity")}>
              <SnapCard snap={sampleRenderedSnap("photographylover", "long-snap", 4, SNAP_LONG_SAMPLE)} reference={SAMPLE_NOW} />
              <SnapCard snap={sampleRenderedSnap("cryptocoinkb", "link-snap", 5, SNAP_LINK_SAMPLE)} reference={SAMPLE_NOW} />
              <SnapCard snap={sampleRenderedSnap("erikah", "short-snap", 6, SNAP_SHORT_SAMPLE)} reference={SAMPLE_NOW} />
              <SnapCard snap={sampleRenderedSnap("nearstats", "picture-snap", 7, SNAP_PICTURE_SAMPLE)} reference={SAMPLE_NOW} />
              <SnapCard snap={sampleRenderedSnap("photographylover", "long-picture-snap", 8, SNAP_LONG_PICTURE_SAMPLE)} reference={SAMPLE_NOW} />
              <SnapCard snap={sampleRenderedSnap("nearstats", "wrapped-snap", 9, SNAP_WRAPPED_SAMPLE)} reference={SAMPLE_NOW} />
            </SnapList>
          </div>
        </Stack>
        <Stack label={t("labels.cardVideos")}>
          <div className="flex flex-col gap-2 sm:gap-3.5" data-demo="card-videos">
            <PostCard post={{ ...samplePost, id: 30, video: CARD_VIDEOS.threeSpeak?.video ?? null, thumbnailUrl: proxiedImageUrl(CARD_VIDEOS.threeSpeakStill) }} reference={SAMPLE_NOW} />
            <PostCard post={{ ...samplePost, id: 31, video: CARD_VIDEOS.youtube?.video ?? null, thumbnailUrl: proxiedImageUrl(CARD_VIDEOS.youtube?.still ?? "") }} reference={SAMPLE_NOW} />
            <PostCard post={{ ...samplePost, id: 32, video: CARD_VIDEOS.skatehive?.video ?? null, thumbnailUrl: null }} reference={SAMPLE_NOW} />
          </div>
        </Stack>
      </Section>

      <Section title={t("sections.postViews")} description={t("descriptions.postViews")}>
        <Row label={t("labels.viewSwitch")}>
          <PostViewSwitch />
        </Row>
        <Stack label={t("labels.compactView")}>
          {/* The compact row, forced for this demo (the reader's choice sets the same attribute on <html>). */}
          <div data-post-view="compact" data-demo="compact-view" className="flex flex-col gap-2 sm:gap-3.5">
            <PostCard post={{ ...samplePost, id: 40 }} reference={SAMPLE_NOW} />
            <PostCard post={{ ...samplePost, id: 41, thumbnailUrl: null, mobileMedia: "excerpt", community: null, topic: { tag: "photography", url: routes.topic("photography") } }} reference={SAMPLE_NOW} />
            <PostCard post={{ ...samplePost, id: 42, video: CARD_VIDEOS.youtube?.video ?? null, thumbnailUrl: proxiedImageUrl(CARD_VIDEOS.youtube?.still ?? "") }} reference={SAMPLE_NOW} />
            <PostCard post={{ ...samplePost, id: 43, title: s("longTitle") }} reference={SAMPLE_NOW} />
          </div>
        </Stack>
        <Stack label={t("labels.postMetaPlaces")}>
          {/* The meta line's right end (postMetaPlace): a long community, a topic, nothing; then the same in the compact row. */}
          {(["card", "compact"] as const).map((view) => (
            <div key={view} data-post-view={view === "compact" ? "compact" : undefined} data-demo={`post-meta-${view}`} className="flex flex-col gap-2 sm:gap-3.5">
              <PostCard post={{ ...samplePost, id: 50, author: toUserRef(META_LONG_AUTHOR), community: toCommunityRef("hive-148441", META_LONG_COMMUNITY) }} reference={SAMPLE_NOW} />
              <PostCard post={{ ...samplePost, id: 51, community: null, topic: { tag: "photography", url: routes.topic("photography") } }} reference={SAMPLE_NOW} />
              <PostCard post={{ ...samplePost, id: 52, authorReputation: undefined, community: null, topic: null, thumbnailUrl: null, mobileMedia: "excerpt" }} reference={SAMPLE_NOW} />
            </div>
          ))}
        </Stack>
        <Stack label={t("labels.ownContentHeader")}>
          <OwnContentHeaderDemo
            posts={[samplePost, { ...samplePost, id: 53, community: toCommunityRef("hive-148441", META_LONG_COMMUNITY) }]}
            reference={SAMPLE_NOW}
          />
        </Stack>
      </Section>

      <Section title={t("sections.interactions")} description={t("descriptions.interactions")}>
        <div id="interactions" data-demo="interactions" className="flex flex-col gap-6">
          <Row label={t("labels.likeMotion")}>
            <LikeDemo liked={false} count={9} />
            <LikeDemo liked={false} count={99} />
            <LikeDemo liked count={1000} />
          </Row>
          <Stack label={t("labels.freshPill")}>
            <FreshListDemo />
          </Stack>
          <Stack label={t("labels.doubleTap")}>
            <SnapList>
              <SnapCard snap={{ ...sampleSnap(s("snapAuthor"), s("snapText")), id: 90, permlink: "double-tap-sample" }} reference={SAMPLE_NOW} />
            </SnapList>
          </Stack>
          <Stack label={t("labels.pressedStates")}>
            <PostSortTabs sort="hot" />
            <PostCard post={{ ...samplePost, id: 91 }} reference={SAMPLE_NOW} />
          </Stack>
          <Stack label={t("labels.skeletonPosts")}>
            <div data-demo="skeleton-posts">
              <FeedSkeleton layout="posts" />
            </div>
          </Stack>
          <Stack label={t("labels.skeletonCompact")}>
            <div data-post-view="compact" data-demo="skeleton-compact">
              <FeedSkeleton layout="posts" />
            </div>
          </Stack>
          <Stack label={t("labels.skeletonSnaps")}>
            <FeedSkeleton layout="snaps" />
          </Stack>
          <Stack label={t("labels.skeletonVideos")}>
            <FeedSkeleton layout="videos" />
          </Stack>
          <Stack label={t("labels.skeletonWatch")}>
            <PostWatchSkeleton />
          </Stack>
        </div>
      </Section>

      <Section title={t("sections.following")} description={t("descriptions.following")}>
        <Stack label={t("labels.followingFeed")}>
          <PostSortTabs sort="following" />
          <PostCard post={{ ...samplePost, id: 3 }} reference={SAMPLE_NOW} />
          <PostCard post={{ ...samplePost, id: 4, author: toUserRef(s("commentAuthor")), thumbnailUrl: null, mobileMedia: "excerpt" }} reference={SAMPLE_NOW} />
        </Stack>
        <Stack label={t("labels.followingReblogs")}>
          <div className="flex flex-col gap-2 sm:gap-3.5" data-demo="following-reblogs">
            <PostCard post={{ ...samplePost, id: 8, author: toUserRef(s("snapAuthor")), rebloggedBy: { by: toUserRef(s("postAuthor")), others: 0 }, reblogCount: 3 }} reference={SAMPLE_NOW} />
            <PostCard post={{ ...samplePost, id: 9, author: toUserRef(s("snapAuthor")), thumbnailUrl: null, mobileMedia: "excerpt", rebloggedBy: { by: toUserRef(s("commentAuthor")), others: 2 }, reblogCount: 7 }} reference={SAMPLE_NOW} />
          </div>
        </Stack>
        <Stack label={t("labels.crossPosts")}>
          <div className="flex flex-col gap-2 sm:gap-3.5" data-demo="cross-posts">
            <PostCard post={{ ...samplePost, id: 40, crossPost: { by: toUserRef(s("commentAuthor")), community: toCommunityRef("hive-200002", s("crossPostCommunity")), createdAt: SAMPLE_NOW, url: routes.post(s("commentAuthor"), "sample-hive-200002") } }} reference={SAMPLE_NOW} />
          </div>
        </Stack>
        <Stack label={t("labels.crossPostOnCommunity")}>
          <PostCard post={{ ...samplePost, id: 41, thumbnailUrl: null, mobileMedia: "excerpt", crossPost: { by: toUserRef(s("commentAuthor")), community: toCommunityRef("hive-200002", s("crossPostCommunity")), createdAt: SAMPLE_NOW, url: routes.post(s("commentAuthor"), "sample-hive-200002") } }} reference={SAMPLE_NOW} hideCommunity />
        </Stack>
        <Stack label={t("labels.crossPostDialog")}>
          <div data-demo="cross-post-dialog">
            <CrossPostDialogDemo post={samplePost} />
          </div>
        </Stack>
        <Stack label={t("labels.followingLoggedOut")}>
          <FollowingFeedEmpty reason="logged-out" />
        </Stack>
        <Stack label={t("labels.followingNoFollows")}>
          <FollowingFeedEmpty reason="no-follows" />
        </Stack>
        <Stack label={t("labels.followingNoPosts")}>
          <FollowingFeedEmpty reason="no-posts" />
        </Stack>
      </Section>

      <Section title={t("sections.newUsers")} description={t("descriptions.newUsers")}>
        <Stack label={t("labels.newUsersFeed")}>
          <PostSortTabs sort="new-users" />
          <NewUsersWindowTabs window="1m" />
          <PostCard post={{ ...samplePost, id: 11, newAuthorDays: 0 }} reference={SAMPLE_NOW} />
          <PostCard post={{ ...samplePost, id: 12, newAuthorDays: 12, thumbnailUrl: null, mobileMedia: "excerpt" }} reference={SAMPLE_NOW} />
        </Stack>
        <Stack label={t("labels.newUsersSixMonths")}>
          <NewUsersWindowTabs window="6m" />
          <PostCard post={{ ...samplePost, id: 13, newAuthorDays: 150 }} reference={SAMPLE_NOW} />
        </Stack>
        <Stack label={t("labels.newUsersEmpty")}>
          <EmptyState title={feed("newUsers.empty.title")} description={feed("newUsers.empty.description")} />
        </Stack>
      </Section>

      <Section title={t("sections.videos")} description={t("descriptions.videos")}>
        <Stack label={t("labels.videoTabs")}>
          <FeedTabRows scope={VIDEO_POSTS} lead={<VideoViewTabs current="videos" />} />
          <VideoGrid>
            <VideoCard post={VIDEO_SAMPLES[1]} reference={VIDEO_SAMPLE_NOW} />
            <VideoCard post={{ ...VIDEO_SAMPLES[0], id: 9390, thumbnailUrl: SHORTS_SAMPLE_PAGE.shorts[0]?.stillUrl ?? null }} reference={VIDEO_SAMPLE_NOW} />
            <VideoCard post={VIDEO_SAMPLES[6]} reference={VIDEO_SAMPLE_NOW} />
            <VideoCard post={VIDEO_SAMPLES[8]} reference={VIDEO_SAMPLE_NOW} />
            <VideoCard post={VIDEO_SAMPLE_NO_STILL} reference={VIDEO_SAMPLE_NOW} />
          </VideoGrid>
        </Stack>
        <Stack label={t("labels.videoRow")}>
          <div className="flex max-w-80 flex-col gap-3">
            <VideoCard post={VIDEO_SAMPLES[3]} reference={VIDEO_SAMPLE_NOW} layout="row" />
            <VideoCard post={VIDEO_SAMPLES[6]} reference={VIDEO_SAMPLE_NOW} layout="row" />
          </div>
        </Stack>
        <Stack label={t("labels.videoGridSkeleton")}>
          <VideoGridSkeleton />
        </Stack>
        <Stack label={t("labels.watchPage")}>
          {WATCH_SAMPLE.video ? <PostWatch post={{ ...WATCH_SAMPLE, video: WATCH_SAMPLE.video }} /> : null}
        </Stack>
        <Stack label={t("labels.shortSlide")}>
          <VideoViewTabs current="shorts" />
          <ShortSlideDemo author={s("snapAuthor")} caption={s("snapText")} still={proxiedImageUrl(SAMPLE_IMAGE_2)} reference={SAMPLE_NOW} />
        </Stack>
        <Stack label={t("labels.shortsStates")}>
          <ShortsFeedSkeleton />
          <DegradedNotice area="shorts" />
          <ErrorState title={videos("shorts.unavailable.title")} description={videos("shorts.unavailable.description")} />
          <EmptyState title={videos("shorts.caughtUp.title")} description={videos("shorts.caughtUp.description")} />
        </Stack>
      </Section>

      <Section title={t("sections.forYou")} description={t("descriptions.forYou")}>
        <Stack label={t("labels.forYouFeed")}>
          <PostSortTabs sort="for-you" />
          <PostCard post={{ ...samplePost, id: 5 }} reference={SAMPLE_NOW} />
          <PostCard post={{ ...samplePost, id: 6, author: toUserRef(s("commentAuthor")), thumbnailUrl: null, mobileMedia: "excerpt", community: null, topic: { tag: "photography", url: routes.topic("photography") } }} reference={SAMPLE_NOW} />
        </Stack>
        <Stack label={t("labels.forYouCold")}>
          <ForYouNotice mode="cold" />
          <PostCard post={{ ...samplePost, id: 7 }} reference={SAMPLE_NOW} />
        </Stack>
        <Stack label={t("labels.forYouOff")}>
          <ForYouNotice mode="off" />
        </Stack>
        <Stack label={t("labels.forYouLoggedOut")}>
          <ForYouFeedEmpty reason="logged-out" />
        </Stack>
        <Stack label={t("labels.forYouNoPosts")}>
          <ForYouFeedEmpty reason="no-posts" />
        </Stack>
        <Stack label={t("labels.forYouCaughtUp")}>
          <div className="flex flex-col gap-2 sm:gap-3.5">
            <PostCard post={{ ...samplePost, id: 11 }} reference={SAMPLE_NOW} />
            <CaughtUpDivider />
            <PostCard post={{ ...samplePost, id: 12 }} reference={SAMPLE_NOW} />
          </div>
        </Stack>
        <Stack label={t("labels.savedPage")}>
          <div className="flex flex-col gap-1">
            <p className="text-[22px] leading-tight font-bold sm:text-[26px]">{saved("title")}</p>
            <p className="text-sm text-muted-foreground">{saved("description")}</p>
          </div>
          <PostCard post={{ ...samplePost, id: 8 }} reference={SAMPLE_NOW} />
        </Stack>
        <Stack label={t("labels.savedEmpty")}>
          <EmptyState title={saved("empty.title")} description={saved("empty.description")} />
        </Stack>
        <Stack label={t("labels.recentlySeenEmpty")}>
          <EmptyState title={recentlySeen("empty.title")} description={recentlySeen("empty.description", { days: RECENTLY_SEEN.days })} />
        </Stack>
        <Stack label={t("labels.recentlySeenOff")}>
          <EmptyState icon={Icons.RecentlySeenIcon} title={recentlySeen("off.title")} description={recentlySeen("off.description")} />
        </Stack>
        <Stack label={t("labels.notInterestedEmpty")}>
          <EmptyState title={notInterested("empty.title")} description={notInterested("empty.description")} />
        </Stack>
        <Stack label={t("labels.contentSettings")}>
          <div className="max-w-md">
            <ContentSettingsDemo hideAutomated />
          </div>
        </Stack>
        <Stack label={t("labels.contentSettingsOff")}>
          <div className="max-w-md">
            <ContentSettingsDemo hideAutomated={false} />
          </div>
        </Stack>
        <Stack label={t("labels.languageSettings")}>
          <div className="max-w-md">
            <LanguageSettings />
          </div>
        </Stack>
        <Stack label={t("labels.privacySettings")}>
          <div className="max-w-md">
            <ReadingPrivacyDemo initial />
          </div>
        </Stack>
        <Stack label={t("labels.privacySettingsOff")}>
          <div className="max-w-md">
            <ReadingPrivacyDemo initial={false} />
          </div>
        </Stack>
      </Section>

      <Section title={t("sections.install")} description={t("descriptions.install")}>
        <Stack label={t("labels.installBannerPrompt")}>
          <div className="max-w-sm">
            <InstallDemo offer="prompt" view="banner" installedText={t("toasts.installPrompt")} />
          </div>
        </Stack>
        <Stack label={t("labels.installBannerIos")}>
          <div className="max-w-sm">
            <InstallDemo offer="ios" view="banner" installedText={t("toasts.installPrompt")} />
          </div>
        </Stack>
        <Stack label={t("labels.installSettingsPrompt")}>
          <div className="max-w-md">
            <InstallDemo offer="prompt" view="settings" installedText={t("toasts.installPrompt")} />
          </div>
        </Stack>
        <Stack label={t("labels.installSettingsIos")}>
          <div className="max-w-md">
            <InstallDemo offer="ios" view="settings" installedText={t("toasts.installPrompt")} />
          </div>
        </Stack>
      </Section>

      <Section title={t("sections.notifications")} description={t("descriptions.notifications")}>
        <Stack label={t("labels.notificationsList")}>
          <NotificationsDemo />
        </Stack>
        <Stack label={t("labels.notificationsManualRead")}>
          <NotificationsDemo autoRead={false} />
        </Stack>
        <Stack label={t("labels.notificationsEmpty")}>
          <NotificationsEmptyDemo />
        </Stack>
        <Stack label={t("labels.notificationsUnavailable")}>
          <NotificationsUnavailableDemo />
        </Stack>
        <Stack label={t("labels.notificationsLoading")}>
          <NotificationsLoadingDemo />
        </Stack>
        <Stack label={t("labels.notificationsError")}>
          <NotificationsErrorDemo />
        </Stack>
        <Stack label={t("labels.notificationsBadges")}>
          <AlertsBadgesDemo />
        </Stack>
        <Stack label={t("labels.notificationsSettings")}>
          <NotificationSettingsDemo />
        </Stack>
      </Section>

      <Section title={t("sections.post")} description={t("descriptions.post")}>
        <Stack label={t("labels.renderedContent")}>
          <Card padding="lg">
            <RenderedBody
              html={renderBody(CONTENT_SAMPLE, { variant: "post" })}
            />
          </Card>
        </Stack>
        <Stack label={t("labels.videoFiles")}>
          <div data-demo="video-files" className="max-w-xl">
            <Card padding="lg">
              <RenderedBody
                variant="snap"
                html={renderBody(VIDEO_SAMPLE, { variant: "snap" })}
              />
            </Card>
          </div>
        </Stack>
        <Stack label={t("labels.hiddenPost")}>
          <HiddenContent visibility={{ hidden: true, reasons: ["communityMute", "nsfw"] }} kind="post">
            <p>{s("postExcerpt")}</p>
          </HiddenContent>
        </Stack>
        <Stack label={t("labels.hiddenComment")}>
          <HiddenContent visibility={{ hidden: true, reasons: ["lowReputation"] }} kind="comment">
            <p>{s("commentC")}</p>
          </HiddenContent>
        </Stack>
        <Stack label={t("labels.foldRow")}>
          <FoldRowDemo />
        </Stack>
        <Stack label={t("labels.commentThread")}>
          <Card padding="lg">
            <CommentList comments={sampleThread(s, SAMPLE_CREATED, SAMPLE_NOW)} reference={SAMPLE_NOW} />
          </Card>
        </Stack>
        <Stack label={t("labels.sidebarBoxes")}>
          <div className="flex max-w-80 flex-col gap-4">
            <CommunityAboutCard
              community={{
                ...toCommunityRef("hive-194913", s("community")),
                subscribers: 10102,
                about: s("communityAbout"),
                activeAuthors: 94,
              }}
            />
            <UserCard user={toUserRef(s("postAuthor"))} title={sidebar("author")} />
            <div data-demo="author-card">
              <UserCard user={sampleProfile} title={sidebar("author")} reputation={sampleProfile.reputation}>
                <ProfileFacts profile={sampleProfile} variant="card" />
              </UserCard>
            </div>
            <UserCard user={sampleProfile} title={sidebar("author")}>
              <ProfileFactsSkeleton variant="card" />
            </UserCard>
          </div>
        </Stack>
        <Stack label={t("labels.postComposer")}>
          <div data-demo="post-composer">
            <PostComposerDemo
              account={s("postAuthor")}
              community={toCommunityRef("hive-194913", s("community"))}
              templates={[
                { id: "t1", kind: "template", name: s("templateName"), title: s("templateTitle"), body: s("templateBody"), tags: ["photography"], community: { name: "hive-194913", title: s("community") }, cover: null, showOnBlog: true, updatedAt: SAMPLE_CREATED },
                { id: "t2", kind: "template", name: s("templateName2"), title: "", body: s("templateBody"), tags: ["travel"], community: null, cover: null, showOnBlog: true, updatedAt: SAMPLE_OLDER },
              ]}
            />
          </div>
        </Stack>
        <Stack label={t("labels.postComposerOffline")}>
          <div data-demo="post-composer-offline">
            <PostComposerDemo account={`${s("postAuthor")}.offline`} community={null} outcome="device" />
          </div>
        </Stack>
        <Stack label={t("labels.draftSaveStatus")}>
          <div data-demo="draft-save-status">
            <DraftSaveStatusDemo />
          </div>
        </Stack>
        <Stack label={t("labels.draftList")}>
          <div data-demo="draft-list" className="max-w-2xl">
            <DraftListDemo
              reference={SAMPLE_NOW}
              drafts={[
                { id: "d1", kind: "draft", label: s("postTitle"), community: toCommunityRef("hive-194913", s("community")), words: 412, updatedAt: SAMPLE_CREATED },
                { id: "d2", kind: "draft", label: s("draftExcerpt"), community: null, words: 38, updatedAt: SAMPLE_OLDER },
                { id: "d3", kind: "draft", label: "", community: toCommunityRef("hive-100001", s("longCommunityName")), words: 0, updatedAt: SAMPLE_OLDER },
              ]}
            />
          </div>
        </Stack>
        <Stack label={t("labels.templateList")}>
          <div data-demo="template-list" className="max-w-2xl">
            <DraftListDemo
              kind="template"
              reference={SAMPLE_NOW}
              drafts={[
                { id: "t1", kind: "template", label: s("templateName"), community: toCommunityRef("hive-194913", s("community")), words: 64, updatedAt: SAMPLE_CREATED },
                { id: "t2", kind: "template", label: s("templateName2"), community: null, words: 120, updatedAt: SAMPLE_OLDER },
              ]}
            />
          </div>
        </Stack>
        <Stack label={t("labels.templateListEmpty")}>
          <div className="max-w-2xl">
            <DraftListDemo kind="template" reference={SAMPLE_NOW} drafts={[]} />
          </div>
        </Stack>
        <Stack label={t("labels.draftListEmpty")}>
          <div className="max-w-2xl">
            <DraftListDemo reference={SAMPLE_NOW} drafts={[]} />
          </div>
        </Stack>
        <Stack label={t("labels.draftListLoading")}>
          <div className="max-w-2xl">
            <DraftListSkeleton rows={3} />
          </div>
        </Stack>
        <Stack label={t("labels.pickerManyJoined")}>
          <div data-demo="picker-many-joined" className="max-w-md">
            <JoinedCommunitiesPickerDemo account={s("postAuthor")} joined={36} />
          </div>
        </Stack>
        <Stack label={t("labels.pickerJoinedLoading")}>
          <div className="max-w-md">
            <JoinedCommunitiesPickerDemo account={s("postAuthor")} joined={undefined} />
          </div>
        </Stack>
        <Stack label={t("labels.pickerNoneJoined")}>
          <div className="max-w-md">
            <JoinedCommunitiesPickerDemo account={s("postAuthor")} joined={0} />
          </div>
        </Stack>
        <Stack label={t("labels.pickerSnapCommunity")}>
          <div data-demo="picker-snap-community">
            <JoinedCommunitiesPickerDemo account={s("postAuthor")} joined={6} snap />
          </div>
        </Stack>
        <Stack label={t("labels.pickerRequired")}>
          <div data-demo="picker-required" className="max-w-md">
            <JoinedCommunitiesPickerDemo account={s("postAuthor")} joined={6} required />
          </div>
        </Stack>
        <Stack label={t("labels.postComposerEdit")}>
          <div data-demo="post-composer-edit">
            <PostComposer
              mode="edit"
              account={s("postAuthor")}
              post={{
                permlink: "demo-post",
                title: s("postTitle"),
                body: `${s("composerText")}\n\n![](${SAMPLE_IMAGE})\n\n![](${SAMPLE_IMAGE_2})`,
                tags: ["photography"],
                category: "photography",
                community: null,
                cover: SAMPLE_IMAGE_2,
              }}
            />
          </div>
        </Stack>
        <Stack label={t("labels.pendingPost")}>
          <div data-demo="pending-post">
            <PendingPostCard
              url={routes.post(s("postAuthor"), "demo-post")}
              watch={false}
              pending={{
                mode: "create",
                author: s("postAuthor"),
                permlink: "demo-post",
                title: s("postTitle"),
                body: s("composerText"),
                tags: ["photography"],
                community: { name: "hive-194913", title: s("community") },
                digest: "0".repeat(64),
                sentAt: Date.parse(SAMPLE_NOW),
              }}
            />
          </div>
        </Stack>
        <Stack label={t("labels.postSkeletons")}>
          <PostDetailSkeleton />
          <CommentThreadSkeleton />
        </Stack>
      </Section>

      <Section title={t("sections.communities")} description={t("descriptions.communities")}>
        <Stack label={t("labels.communityHeader")}>
          <CommunityHeader community={sampleCommunity} />
        </Stack>
        <Stack label={t("labels.communityAboutCards")}>
          <div className="flex max-w-80 flex-col gap-4">
            <CommunityAboutCards community={sampleCommunity} extras={sampleCommunityExtras} />
          </div>
        </Stack>
        <Stack label={t("labels.communityAboutPanel")}>
          <div className="max-w-97.5">
            <CommunityAboutPanel community={sampleCommunity} extras={sampleCommunityExtras} />
          </div>
        </Stack>
        <Stack label={t("labels.communityRows")}>
          <Card>
            <CommunityRows
              communities={[
                { ...joinedSample[0], about: s("communityAbout"), activeAuthors: 175 },
                { ...joinedSample[1], about: s("secondAbout"), activeAuthors: 154 },
              ]}
            />
          </Card>
        </Stack>
        <Stack label={t("labels.yourCommunities")}>
          <YourCommunitiesCardView communities={joinedSample} />
        </Stack>
        <Stack label={t("labels.joinedNav")}>
          <div className="w-57" data-demo="joined-nav">
            <NavList label={t("labels.joinedNav")}>
              <JoinedCommunitiesNavView communities={joinedMany} pathname={joinedSample[0].url} />
            </NavList>
          </div>
        </Stack>
        <Stack label={t("labels.topicHeader")}>
          <TopicHeader tag={s("topicTag")} />
        </Stack>
        <Stack label={t("labels.pinnedPost")}>
          <PostCard post={{ ...samplePost, id: 3 }} reference={SAMPLE_NOW} hideCommunity pinned />
        </Stack>
      </Section>

      <Section title={t("sections.profile")} description={t("descriptions.profile")}>
        <Stack label={t("labels.profileHeader")}>
          <ProfileHeader profile={sampleProfile} tabs={<ProfileTabs account={s("postAuthor")} />} />
        </Stack>
        <Stack label={t("labels.profileHeaderQuiet")}>
          <ProfileHeader profile={{ ...sampleProfile, coverUrl: null, about: null, location: null, website: null, displayName: s("commentB"), name: s("commentB"), followers: 0, following: 1, reputation: 25, postCount: 0, ownHp: amountOf(BigInt(0), "HP") }} />
        </Stack>
        <Row label={t("labels.profileActions")}>
          <EditProfileButton />
          <RelationDemo on={false} offLabel={sidebar("follow")} onLabel={sidebar("following")} variant="primary" />
          <RelationDemo on offLabel={sidebar("follow")} onLabel={sidebar("following")} variant="primary" />
        </Row>
        <Stack label={t("labels.profileBlog")}>
          <div className="flex flex-col gap-2 sm:gap-3" data-demo="profile-blog">
            <ProfileTabControls>
              <ProfilePostViewTabs account={s("postAuthor")} />
            </ProfileTabControls>
            <PostCard post={{ ...samplePost, id: 21, reblogCount: 2 }} reference={SAMPLE_NOW} />
            <PostCard post={{ ...samplePost, id: 22, author: toUserRef(s("snapAuthor")), thumbnailUrl: null, mobileMedia: "excerpt", rebloggedBy: { by: toUserRef(s("postAuthor")), others: 0 }, reblogCount: 5 }} reference={SAMPLE_NOW} />
          </div>
        </Stack>
        <Stack label={t("labels.profileBlogEmpty")}>
          <ProfileBlogPosts account={s("postAuthor")} initialPage={{ posts: [], nextCursor: null, asOf: SAMPLE_NOW }} />
        </Stack>
        <Stack label={t("labels.userRows")}>
          <Card>
            <UserRows users={[sampleProfile, { ...sampleProfile, name: s("commentA"), displayName: s("commentA"), about: null, reputation: 61 }]} />
          </Card>
        </Stack>
        <Stack label={t("labels.profileSkeleton")}>
          <ProfileHeaderSkeleton tabs={<ProfileTabsSkeleton />} />
        </Stack>
        <Stack label={t("labels.profileEdit")}>
          <ProfileEditDemo profile={sampleEditableProfile} imageUrl={SAMPLE_IMAGE} />
        </Stack>
        <Stack label={t("labels.profileEditBroken")}>
          <ProfileEditDemo profile={sampleEditableProfile} imageUrl={SAMPLE_IMAGE} brokenMetadata />
        </Stack>
        <Stack label={t("labels.profileEditSkeleton")}>
          <ProfileEditSkeleton />
        </Stack>
      </Section>

      <Section title={t("sections.buttons")} description={t("descriptions.buttons")}>
        <Row label={t("labels.variants")}>
          <Button variant="primary">{t("labels.primary")}</Button>
          <Button variant="secondary">{t("labels.secondary")}</Button>
          <Button variant="ghost">{t("labels.ghost")}</Button>
        </Row>
        <Row label={t("labels.small")}>
          <Button variant="primary" size="sm">{t("labels.primary")}</Button>
          <Button variant="secondary" size="sm">{t("labels.secondary")}</Button>
          <Button variant="ghost" size="sm">{t("labels.ghost")}</Button>
        </Row>
        <Row label={t("labels.withIcon")}>
          <Button variant="primary">
            <Icons.PlusIcon aria-hidden />
            {t("labels.createPost")}
          </Button>
          <Button variant="secondary" size="icon" label={t("labels.search")}>
            <Icons.SearchIcon />
          </Button>
          <Button variant="ghost" size="icon" label={t("labels.share")}>
            <Icons.ShareIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" label={t("labels.close")}>
            <Icons.CloseIcon />
          </Button>
        </Row>
        <Row label={t("labels.states")}>
          <Button variant="primary" loading>{t("labels.saving")}</Button>
          <Button variant="secondary" loading>{t("labels.saving")}</Button>
          <Button variant="primary" disabled>{t("labels.disabled")}</Button>
          <Button variant="ghost" aria-pressed>{t("labels.pressed")}</Button>
        </Row>
      </Section>

      <Section title={t("sections.fields")} description={t("descriptions.fields")}>
        <Card padding="lg" className="gap-6">
          <SearchBox label={t("fields.searchLabel")} placeholder={t("fields.searchPlaceholder")} />
          <TextField label={t("fields.name")} placeholder={t("fields.namePlaceholder")} />
          <TextField label={t("fields.title")} hint={t("fields.titleHint")} required />
          <TextField label={t("fields.account")} defaultValue={t("fields.accountValue")} error={t("fields.accountError")} />
          <TextField label={t("fields.disabled")} defaultValue={t("fields.disabledValue")} disabled />
          <TextareaField label={t("fields.comment")} placeholder={t("fields.commentPlaceholder")} hint={t("fields.commentHint")} />
          <SliderDemo label={t("fields.slider")} />
          <TagsDemo initial={["photography", "travel"]} />
          <SelectField
            label={t("fields.language")}
            placeholder={t("fields.languagePlaceholder")}
            options={[
              { value: "en", label: t("fields.languages.en") },
              { value: "es", label: t("fields.languages.es") },
              { value: "pt", label: t("fields.languages.pt") },
            ]}
          />
          <SelectField
            label={t("fields.community")}
            error={t("fields.communityError")}
            options={[{ value: "photography", label: s("community") }]}
          />
          <RadioGroupField
            label={t("fields.feed")}
            hint={t("fields.feedHint")}
            defaultValue="foryou"
            options={[
              { value: "foryou", label: t("fields.feeds.foryou") },
              { value: "following", label: t("fields.feeds.following") },
              { value: "latest", label: t("fields.feeds.latest") },
            ]}
          />
          <CheckboxField label={t("fields.nsfw")} hint={t("fields.nsfwHint")} />
          <CheckboxField label={t("fields.terms")} error={t("fields.termsError")} />
          <SwitchField label={t("fields.notifications")} defaultChecked />
          <SwitchField label={t("fields.disabledSwitch")} disabled />
        </Card>
      </Section>

      <Section title={t("sections.tabs")} description={t("descriptions.tabs")}>
        <Tabs defaultValue="best">
          <TabsList aria-label={t("tabs.sortLabel")}>
            <TabsTrigger value="best">{t("tabs.best")}</TabsTrigger>
            <TabsTrigger value="hot">{t("tabs.hot")}</TabsTrigger>
            <TabsTrigger value="new">{t("tabs.new")}</TabsTrigger>
            <TabsTrigger value="top">{t("tabs.top")}</TabsTrigger>
          </TabsList>
          <TabsContent value="best">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.best") })}</p>
          </TabsContent>
          <TabsContent value="hot">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.hot") })}</p>
          </TabsContent>
          <TabsContent value="new">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.new") })}</p>
          </TabsContent>
          <TabsContent value="top">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.top") })}</p>
          </TabsContent>
        </Tabs>
        <Tabs defaultValue="new">
          <TabsList aria-label={t("tabs.commentSortLabel")}>
            <TabsTrigger value="best" size="sm">{t("tabs.best")}</TabsTrigger>
            <TabsTrigger value="new" size="sm">{t("tabs.new")}</TabsTrigger>
            <TabsTrigger value="old" size="sm">{t("tabs.old")}</TabsTrigger>
          </TabsList>
        </Tabs>
      </Section>

      <Section title={t("sections.actions")} description={t("descriptions.actions")}>
        <Row label={t("labels.like")}>
          <LikeDemo liked={false} count={86} />
          <LikeDemo liked count={113} />
          <LikeDemo liked count={1234} pending />
          <LikeDemo liked={false} count={9} size="sm" />
          <LikeDemo liked count={6} size="sm" />
          <LikeDemo liked={false} count={0} />
          <LikeDemo liked={false} count={12} status="loading" />
          <LikeDemo liked={false} count={12} status="error" />
        </Row>
        <Row label={t("labels.reblog")}>
          <ReblogDemo reblogged={false} count={14} explain />
          <ReblogDemo reblogged count={15} />
          <ReblogDemo reblogged count={15} pending />
          <ReblogDemo reblogged={false} count={0} />
          <ReblogDemo reblogged={false} />
          <ReblogDemo reblogged={false} count={4} status="loading" />
          <ReblogDemo reblogged={false} count={4} status="error" />
        </Row>
        <Stack label={t("labels.rebloggersOpen")}>
          <div className="flex min-h-[30rem] items-start justify-end gap-3" data-demo="rebloggers-open">
            <ReblogDemo reblogged count={27} />
          </div>
        </Stack>
        <Row label={t("labels.vote")}>
          <VoteBadge amount={s("postPayout")} />
          <VoteBadge amount={s("postPayout")} count={102} />
          <VoteBadge amount={s("postPayout")} count={102} vote="up" />
          <VoteBadge amount={s("postPayout")} count={102} pending />
          <VoteBadge amount={s("finalPayout")} count={12} paidOut />
          <VoteBadge amount={s("finalPayout")} paidOut />
        </Row>
        <Row label={t("labels.voteCompact")}>
          <VoteBadge amount={s("commentPayout")} size="sm" />
          <VoteBadge amount={s("commentPayout")} count={7} size="sm" />
          <VoteBadge amount={s("commentPayout")} count={7} size="sm" vote="down" />
          <VoteBadge amount={s("commentPayout")} count={7} size="sm" paidOut />
          <VoteBadge amount={s("commentPayout")} count={7} size="quiet" />
        </Row>
        <Row label={t("labels.voteWeight")}>
          <VoteWeightDemo amount={s("postPayout")} />
          <VoteBadge amount={s("estimatedPayout")} vote="up" votePercent={50} estimated />
          <VoteWeightDemo amount={s("commentPayout")} size="sm" />
        </Row>
        <Stack label={t("labels.voteWeightOpen")}>
          <div className="flex min-h-[30rem] items-start justify-end gap-3" data-demo="vote-weight-open">
            <VoteWeightDemo amount={s("commentPayout")} size="sm" initial={{ direction: "up", percent: 50 }} />
            <VoteWeightDemo amount={s("postPayout")} />
          </div>
        </Stack>
        <Row label={t("labels.voters")}>
          <VotersDemo amount={s("postPayout")} milliHbd={14990} />
          <VotersDemo amount={s("commentPayout")} milliHbd={3} size="sm" />
          <VotersDemo amount={s("finalPayout")} milliHbd={13240} paidOut />
          <VotersDemo amount={s("postPayout")} milliHbd={14990} status="loading" />
          <VotersDemo amount={s("postPayout")} milliHbd={14990} status="error" />
        </Row>
        <Stack label={t("labels.likersOpen")}>
          <div className="flex min-h-[30rem] items-start gap-3" data-demo="likers-open">
            <LikeDemo liked count={113} />
            <LikeDemo liked={false} count={9} size="sm" />
          </div>
        </Stack>
        <Stack label={t("labels.votersOpen")}>
          <div className="flex min-h-[34rem] items-start justify-end" data-demo="voters-open">
            <VotersDemo amount={s("postPayout")} milliHbd={14990} />
          </div>
        </Stack>
        <Stack label={t("labels.voteSettings")}>
          <div className="max-w-md">
            <VoteWeightSettings initial={{ upPercent: 50, downPercent: 100 }} />
          </div>
        </Stack>
        <Row label={t("labels.tip")}>
          <TipButton />
          <TipButton size="sm" />
        </Row>
        <Row label={t("labels.follow")}>
          <RelationDemo on={false} offLabel={sidebar("follow")} onLabel={sidebar("following")} />
          <RelationDemo on offLabel={sidebar("follow")} onLabel={sidebar("following")} />
          <RelationDemo on={false} offLabel={sidebar("join")} onLabel={sidebar("joined")} variant="primary" />
          <RelationDemo on offLabel={sidebar("join")} onLabel={sidebar("joined")} variant="primary" />
        </Row>
        <Stack label={t("labels.composerToolbarFull")}>
          <ComposerToolbarDemo set="full" />
        </Stack>
        <Stack label={t("labels.composerToolbarCompact")}>
          <ComposerToolbarDemo set="compact" />
        </Stack>
        <Stack label={t("labels.suggestionList")}>
          <SuggestionListDemo names={[s("postAuthor"), s("commentAuthor")]} />
        </Stack>
        <Stack label={t("labels.composerPost")}>
          <div data-demo="composer-post">
            <ComposerDemo variant="post" initial={s("composerPostText")} />
          </div>
        </Stack>
        <Stack label={t("labels.composerEmpty")}>
          <ComposerDemo />
        </Stack>
        <Stack label={t("labels.composerTyping")}>
          <ComposerDemo initial={s("composerText")} />
        </Stack>
        <Stack label={t("labels.composerError")}>
          <ComposerDemo initial={s("composerText")} error={t("composerErrorText")} />
        </Stack>
        <Stack label={t("labels.composerUpload")}>
          <div data-demo="composer-upload">
            <ComposerUploadDemo account={s("postAuthor")} url={SAMPLE_IMAGE} />
          </div>
        </Stack>
        <Stack label={t("labels.composerUploadFailed")}>
          <div data-demo="composer-upload-failed">
            <ComposerUploadDemo account={s("postAuthor")} url={SAMPLE_IMAGE} error="too-large" delayMs={1500} />
          </div>
        </Stack>
        <Stack label={t("labels.videoComposerShort")}>
          <div data-demo="video-composer-short">
            <VideoComposerDemo account={s("postAuthor")} mode="short" thumbnail={SAMPLE_IMAGE} />
          </div>
        </Stack>
        <Stack label={t("labels.videoComposerLong")}>
          <div data-demo="video-composer-long">
            <VideoComposerDemo account={s("postAuthor")} mode="long" thumbnail={SAMPLE_IMAGE} />
          </div>
        </Stack>
        <Stack label={t("labels.videoUploadStates")}>
          <div className="flex flex-col gap-3" data-demo="video-upload-states">
            <VideoUploadRowDemo mode="short" state={{ phase: "checking" }} />
            <VideoUploadRowDemo mode="short" state={{ phase: "uploading", acknowledged: 37, total: 100, reconnecting: false }} thumbnail={{ status: "uploading" }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "uploading", acknowledged: 62, total: 100, reconnecting: true }} thumbnail={{ status: "ready", url: SAMPLE_IMAGE }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "uploaded", asset: "demo", duration: 61 }} thumbnail={{ status: "ready", url: SAMPLE_IMAGE }} />
            <VideoUploadRowDemo mode="short" state={{ phase: "uploaded", asset: "demo", duration: 30 }} thumbnail={{ status: "failed" }} />
            <VideoUploadRowDemo mode="short" state={{ phase: "failed", error: "too-long" }} />
            <VideoUploadRowDemo mode="short" state={{ phase: "failed", error: "not-portrait" }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "failed", error: "too-large" }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "failed", error: "wrong-type" }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "failed", error: "expired" }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "failed", error: "unavailable" }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "failed", error: "rate-limited" }} />
            <VideoUploadRowDemo mode="long" state={{ phase: "failed", error: "upload-off" }} />
          </div>
        </Stack>
        <Stack label={t("labels.snapComposer")}>
          <div data-demo="snap-composer">
            <SnapComposerDemo account={s("postAuthor")} />
          </div>
        </Stack>
        <Stack label={t("labels.snapComposerLongCommunity")}>
          <div data-demo="snap-composer-long-community">
            <SnapComposerDemo account={s("postAuthor")} community={toCommunityRef("hive-100099", s("longCommunityName"))} />
          </div>
        </Stack>
        <Stack label={t("labels.snapComposerTooLong")}>
          <SnapComposerDemo account={s("postAuthor")} initial={s("snapText").repeat(2)} />
        </Stack>
        <Stack label={t("labels.inlineReply")}>
          <div className="ml-4 border-l border-border pl-5 max-sm:pl-3" data-demo="inline-reply">
            <ComposerDemo mode="reply" name={s("postAuthor")} />
          </div>
        </Stack>
        <Stack label={t("labels.inlineEdit")}>
          <div className="flex flex-col gap-2" data-demo="inline-edit">
            <Row label={t("labels.ownerMenu")}>
              <OwnerMenuDemo name={s("postAuthor")} canDelete />
              <OwnerMenuDemo name={s("postAuthor")} canDelete={false} />
            </Row>
            <div className="ml-4 border-l border-border pl-5 max-sm:pl-3">
              <ComposerDemo mode="edit" name={s("postAuthor")} initial={s("composerText")} />
            </div>
          </div>
        </Stack>
        <Stack label={t("labels.snapEdit")}>
          <div className="max-w-150" data-demo="snap-edit">
            <SnapEditDemo snap={{ ...sampleSnap(s("postAuthor"), s("snapText")), permlink: "snap-edit-sample", visibility: { hidden: false, reasons: [] }, editedAt: null, excerpt: "", asOf: SAMPLE_NOW }} source={s("snapText")} />
          </div>
        </Stack>
        <Stack label={t("labels.actionBarCard")}>
          <div data-demo="action-bar-card">
            <ActionBarDemo variant="card" likes={112} replies={24} votes={128} reblogs={14} amount={s("postPayout")} />
          </div>
        </Stack>
        <Stack label={t("labels.actionBarWidths")}>
          <div className="flex flex-col gap-3" data-demo="action-bar-widths">
            {ACTION_ROW_WIDTHS.map((width) => (
              <div key={width} className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("labels.rowWidth", { width })}</span>
                <div className={`rounded-lg border border-dashed border-border px-0 ${ACTION_ROW_WIDTH_CLASS[width]}`}>
                  <ActionBarDemo variant="card" likes={112} replies={24} votes={128} reblogs={14} amount={s("postPayout")} />
                </div>
              </div>
            ))}
            {ACTION_ROW_WIDTHS.slice(0, 2).map((width) => (
              <div key={`snap-${width}`} className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("labels.snapRowWidth", { width })}</span>
                <div className={`rounded-lg border border-dashed border-border ${ACTION_ROW_WIDTH_CLASS[width]}`}>
                  <ActionBarDemo variant="snap" likes={31} replies={3} votes={14} amount={s("snapPayout")} />
                </div>
              </div>
            ))}
          </div>
        </Stack>
        <Stack label={t("labels.actionBarPaidOut")}>
          <ActionBar
            variant="card"
            like={{ liked: true, count: 57 }}
            replies={{ count: 0 }}
            vote={{ amount: s("finalPayout"), count: 96, paidOut: true }}
            save={{ saved: true }}
          />
        </Stack>
        <Stack label={t("labels.actionBarSnap")}>
          <div data-demo="action-bar-snap">
            <ActionBarDemo variant="snap" likes={31} replies={3} votes={14} amount={s("snapPayout")} />
          </div>
        </Stack>
        <Stack label={t("labels.actionBarComment")}>
          <div data-demo="action-bar-comment">
            <ActionBarDemo variant="comment" likes={9} replies={0} votes={0} amount={s("commentPayout")} />
          </div>
        </Stack>
      </Section>

      <Section title={t("sections.display")} description={t("descriptions.display")}>
        <Row label={t("labels.badges")}>
          <Badge>{s("via", { app: s("snapApp") })}</Badge>
          <Badge size="md" render={<a href="#display" />}>{s("tag")}</Badge>
          <Badge variant="outline">{t("labels.outline")}</Badge>
          <Badge variant="primary">{t("labels.new")}</Badge>
          {/* The xs pill: an author's reputation after their name (ReputationScore). */}
          <ReputationScore score={72} account={s("postAuthor")} />
        </Row>
        <Row label={t("labels.reputationDetails")}>
          {/* The badge's panel (hover, keyboard focus or a press), each state; the live one reads the account's KE. */}
          {([{ status: "loading" }, { status: "done", ke: 1.3449 }, { status: "failed" }] as const).map((ke) => (
            <div key={ke.status} data-demo={`reputation-details-${ke.status}`} className="rounded-lg border border-border bg-popover px-3 py-2 shadow-popup">
              <ReputationDetails score={72} ke={ke} />
            </div>
          ))}
        </Row>
        <Row label={t("labels.avatars")}>
          <Avatar name={s("community")} size="xs" />
          <Avatar name={s("commentAuthor")} size="sm" />
          <Avatar name={s("postAuthor")} size="md" />
          <Avatar name={s("snapAuthor")} size="lg" />
          <Avatar name={s("brokenImage")} src="data:image/png;base64,AA==" size="lg" />
        </Row>
        <Card>
          <CardTitle>{t("labels.cardTitle")}</CardTitle>
          <CardDescription>{t("labels.cardDescription")}</CardDescription>
          <Separator />
          <CardDescription>{t("labels.separatorBelow")}</CardDescription>
        </Card>
      </Section>

      <Section title={t("sections.navigation")} description={t("descriptions.navigation")}>
        <Row label={t("labels.navPills")}>
          <NavPills label={t("labels.navPills")}>
            <NavPill href="/dev/ui" active section="posts" icon={Icons.PostsIcon}>{t("labels.posts")}</NavPill>
            <NavPill href={routes.snaps()} section="snaps" icon={Icons.SnapsIcon}>{t("labels.snaps")}</NavPill>
          </NavPills>
          <NavPills label={t("labels.navPillsSnaps")}>
            <NavPill href="/dev/ui" section="posts" icon={Icons.PostsIcon}>{t("labels.posts")}</NavPill>
            <NavPill href={routes.snaps()} active section="snaps" icon={Icons.SnapsIcon}>{t("labels.snaps")}</NavPill>
            <NavPill href={routes.videos()} section="videos" icon={Icons.VideosIcon}>{t("labels.videos")}</NavPill>
          </NavPills>
          <NavPills label={t("labels.navPillsVideos")}>
            <NavPill href="/dev/ui" section="posts" icon={Icons.PostsIcon}>{t("labels.posts")}</NavPill>
            <NavPill href={routes.videos()} active section="videos" icon={Icons.VideosIcon}>{t("labels.videos")}</NavPill>
          </NavPills>
          <ThemeToggle />
        </Row>
        <Stack label={t("labels.navList")}>
          <div className="w-57">
            <NavList label={t("labels.navList")}>
              <NavListGroup heading={t("labels.feeds")}>
                <NavListItem href="/dev/ui" icon={Icons.PopularIcon} active>{t("labels.popular")}</NavListItem>
                <NavListItem href={routes.forYou()} icon={Icons.ForYouIcon}>{t("labels.forYou")}</NavListItem>
              </NavListGroup>
            </NavList>
          </div>
        </Stack>
        <Stack label={t("labels.backLink")}>
          <div className="flex max-w-97.5 flex-col gap-3">
            <PostPageHeader community={samplePost.community} />
            <PostPageHeader community={null} />
            <SnapPageHeader />
          </div>
        </Stack>
        <Stack label={t("labels.tabBar")}>
          <div className="max-w-97.5">
            <TabBar label={t("labels.tabBar")}>
              <TabBarItem href="/dev/ui" icon={Icons.HomeIcon} active>{t("labels.home")}</TabBarItem>
              <TabBarItem href={routes.communities()} icon={Icons.CommunitiesIcon}>{t("labels.communities")}</TabBarItem>
              <TabBarItem href={routes.alerts()} icon={Icons.AlertsIcon}>{t("labels.alerts")}</TabBarItem>
            </TabBar>
          </div>
        </Stack>
        {/* Pending looks, held still: a link is pending while it holds a [data-pending] marker
            (LinkPending sets it from useLinkStatus); here the marker is written in by hand. */}
        <Stack label={t("labels.pendingTabs")}>
          <NavTabs label={t("labels.pendingTabs")}>
            <NavTab href="/dev/ui" active>{t("labels.hot")}</NavTab>
            <NavTab href={routes.scopedFeed({ kind: "all" }, "new")}>
              {t("labels.new")}
              <span data-pending="" hidden />
            </NavTab>
          </NavTabs>
        </Stack>
        <Stack label={t("labels.pendingNav")}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="w-57">
              <NavList label={t("labels.pendingNav")}>
                <NavListGroup>
                  <NavListItem href="/dev/ui" icon={Icons.PopularIcon} active>{t("labels.popular")}</NavListItem>
                  <NavListItem href={routes.communities()} icon={Icons.CommunitiesIcon}>
                    {t("labels.communities")}
                    <span data-pending="" hidden />
                  </NavListItem>
                </NavListGroup>
              </NavList>
            </div>
            <div className="max-w-97.5 grow">
              <TabBar label={t("labels.pendingNav")}>
                <TabBarItem href="/dev/ui" icon={Icons.HomeIcon} active>{t("labels.home")}</TabBarItem>
                <TabBarItem href={routes.communities()} icon={Icons.CommunitiesIcon}>
                  {t("labels.communities")}
                  <span data-pending="" hidden />
                </TabBarItem>
              </TabBar>
            </div>
          </div>
        </Stack>
        <Stack label={t("labels.navProgress")}>
          <div className="h-0.5 w-full overflow-hidden rounded-full bg-muted">
            <NavProgressBar />
          </div>
        </Stack>
      </Section>

      <Section title={t("sections.feedback")} description={t("descriptions.feedback")}>
        <Stack label={t("labels.skeleton")}>
          <PostCardSkeleton />
          <Skeleton className="h-3.5 w-40" />
        </Stack>
        <Row label={t("labels.spinner")}>
          <Spinner />
        </Row>
        <Stack label={t("labels.empty")}>
          <EmptyState
            title={t("empty.title")}
            description={t("empty.description")}
            action={<Button variant="secondary">{t("empty.action")}</Button>}
          />
        </Stack>
        <Stack label={t("labels.error")}>
          <ErrorState
            title={t("error.title")}
            description={t("error.description")}
            action={<Button variant="secondary">{t("error.action")}</Button>}
          />
        </Stack>
        <Row label={t("labels.relativeTime")}>
          <RelativeTime date={SAMPLE_CREATED} reference={SAMPLE_NOW} />
        </Row>
        <Stack label={t("labels.contentImage")}>
          <ContentImage src={proxiedImageUrl(SAMPLE_IMAGE) ?? ""} alt={s("postImage")} />
        </Stack>
        <Stack label={t("labels.toast")}>
          <ToastDemo />
        </Stack>
      </Section>

      <Section title={t("sections.overlays")} description={t("descriptions.overlays")}>
        <Row label={t("labels.overlays")}>
          <DialogDemo />
          <DropdownDemo />
          <TooltipDemo />
        </Row>
      </Section>

      <Section title={t("sections.account")} description={t("descriptions.account")}>
        <Row label={t("labels.accountMenu")}>
          <AccountMenu />
        </Row>
        <Stack label={t("labels.manaBars")}>
          <div className="flex flex-col gap-4">
            <ManaBarsDemo />
          </div>
        </Stack>
        <Stack label={t("labels.loginPanel")}>
          <div className="max-w-md">
            <LoginPanelDemo />
          </div>
        </Stack>
        <Stack label={t("labels.legal")}>
          <div className="flex max-w-md flex-col gap-3">
            <LegalLinks />
            <LegalNote message="settingsPrivacy" />
          </div>
        </Stack>
        <Stack label={t("labels.loginProgress")}>
          <div className="flex max-w-md flex-col gap-3">
            <LoginProgress step="challenge" provider="keychain" hiveAuthLink={undefined} />
            <LoginProgress step="wallet" provider="keychain" hiveAuthLink={undefined} />
            <LoginProgress step="verifying" provider="keychain" hiveAuthLink={undefined} />
            <LoginProgress step="wallet" provider="hiveauth" hiveAuthLink="has://auth_req/ZGV2LXVp" />
          </div>
        </Stack>
        <Row label={t("labels.googleButton")}>
          <GoogleSignInButton />
          <GoogleSignInButton intent="confirm" />
        </Row>
        <Stack label={t("labels.googleSteps")}>
          <div className="grid max-w-3xl gap-4 md:grid-cols-2">
            <Card>
              <GoogleSteps google={{ email: "you@example.com", account: null, authority: null }} session={null} />
            </Card>
            <Card>
              <GoogleSteps
                google={{ email: "you@example.com", account: s("postAuthor"), authority: "missing" }}
                session={{ ...DEMO_SESSION, account: s("postAuthor"), user: toUserRef(s("postAuthor")) }}
              />
            </Card>
          </div>
        </Stack>
        <Stack label={t("labels.appAuthority")}>
          <div className="grid max-w-3xl gap-4 md:grid-cols-2">
            <Card>
              <AppAuthorityPanel account={s("postAuthor")} state="missing" canGrant reauthRequired={false} />
            </Card>
            <Card>
              <AppAuthorityPanel account={s("postAuthor")} state="granted" canGrant reauthRequired={false} />
            </Card>
            <Card>
              <AppAuthorityPanel account={s("postAuthor")} state="missing" canGrant reauthRequired />
            </Card>
          </div>
        </Stack>
        <Stack label={t("labels.createAccount")}>
          <div className="grid max-w-5xl gap-4 lg:grid-cols-3">
            <CreateAccountDemo initial={{ kind: "eligible" }} />
            <CreateAccountDemo initial={{ kind: "unavailable", refusal: "already-created" }} />
            <CreateAccountDemo initial={{ kind: "failed", account: "newbie", reason: "name-taken" }} />
          </div>
        </Stack>
        <Stack label={t("labels.createAccountQueue")}>
          <div className="grid max-w-5xl gap-4 lg:grid-cols-3">
            <CreateAccountDemo initial={{ kind: "queued", account: "newbie", state: "waiting", position: 4, wait: { kind: "days", days: 3 }, requestedAt: "2026-12-23T10:00:00.000Z" }} />
            <CreateAccountDemo initial={{ kind: "queued", account: "newbie", state: "creating", position: 1, wait: { kind: "soon" }, requestedAt: "2026-12-23T10:00:00.000Z" }} />
            <CreateAccountDemo initial={{ kind: "created", account: "newbie" }} />
          </div>
        </Stack>
        <Stack label={t("labels.accountKeys")}>
          <div className="max-w-md">
            <AccountKeysCard account="newbie" />
          </div>
        </Stack>
        <Row label={t("labels.walletApproval")}>
          <WalletApprovalCard provider="keychain" />
          <WalletApprovalCard provider="hiveauth" />
        </Row>
        <Row label={t("labels.qrCode")}>
          <QrCode value="has://auth_req/ZGV2LXVp" label={t("labels.qrCode")} />
        </Row>
      </Section>

      <Section title={t("sections.wallet")} description={t("descriptions.wallet")}>
        <Stack label={t("labels.walletOwner")}>
          <WalletDemo wallet={sampleWallet(s("postAuthor"))} />
        </Stack>
        <Stack label={t("labels.walletHistory")}>
          <WalletHistory account={s("postAuthor")} filter="all" initialPage={sampleHistory(s("postAuthor"))} />
        </Stack>
        <Stack label={t("labels.walletEmpty")}>
          <WalletHistory account={s("postAuthor")} filter="savings" initialPage={{ entries: [], cursor: null, asOf: SAMPLE_NOW }} />
          <WalletHistoryError account={s("postAuthor")} filter="all" />
        </Stack>
        <Stack label={t("labels.walletLoading")}>
          <WalletOverviewSkeleton />
          <WalletHistorySkeleton />
        </Stack>
      </Section>

      <Section title={t("sections.governance")} description={t("descriptions.governance")}>
        <GovernanceDemo witnesses={sampleWitnessPage()} proposals={sampleProposalPage()} funding={SAMPLE_FUNDING} />
        <Stack label={t("labels.governanceEmpty")}>
          <GovernanceViewerProvider demoState={{ status: "logged-out" }}>
            <WitnessList listKey="dev:witnesses-empty" initialPage={{ witnesses: [], cursor: null, asOf: SAMPLE_NOW }} />
            <ProposalList tab="upcoming" initialPage={{ proposals: [], cursor: null, asOf: SAMPLE_NOW }} />
          </GovernanceViewerProvider>
          <ErrorState title={g("witnesses.error.title")} description={g("witnesses.error.description")} />
        </Stack>
        <Stack label={t("labels.governanceLoadingLists")}>
          <ProposalTabs tab={null} />
          <FundingCardSkeleton />
          <WitnessListSkeleton />
          <ProposalListSkeleton />
        </Stack>
      </Section>

      <Section title={t("sections.paging")} description={t("descriptions.paging")}>
        <Stack label={t("labels.pagination")}>
          <Pagination nextHref="/dev/ui?page=2" status={t("labels.page", { page: 1 })} />
          <Pagination previousHref="/dev/ui" nextHref="/dev/ui?page=3" status={t("labels.page", { page: 2 })} />
        </Stack>
        <Stack label={t("labels.loadMore")}>
          <LoadMoreDemo />
        </Stack>
      </Section>

      <Section title={t("sections.icons")} description={t("descriptions.icons")}>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ICON_NAMES.map((name) => {
            const Icon = Icons[name] as Icons.IconComponent;
            return (
              <li key={name} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[13px]">
                <Icon aria-hidden className="size-[18px]" />
                {name}
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={t("sections.tokens")} description={t("descriptions.tokens")}>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TOKENS.map(([name, swatch]) => (
            <li key={name} className="flex items-center gap-2 text-[13px]">
              <span aria-hidden className={`size-8 shrink-0 rounded-lg border border-border ${swatch}`} />
              {name}
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-xl font-semibold">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

function Stack({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
      {children}
    </div>
  );
}
