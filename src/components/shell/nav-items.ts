import { routes } from "@/config/routes";
import { ALL_POSTS, parseFeedTab } from "@/domain/post/post";
import {
  AlertsIcon,
  CommunitiesIcon,
  FollowingIcon,
  ForYouIcon,
  GovernanceIcon,
  NewUsersIcon,
  HomeIcon,
  PlusIcon,
  PopularIcon,
  PostsIcon,
  ProfileIcon,
  SnapsIcon,
  VideosIcon,
  WalletPageIcon,
  type IconComponent,
} from "@/components/ui/icons";
import type { Section } from "@/components/ui/nav";

/**
 * Every navigation entry of the shell, in one list: the section switch, the left navigation and
 * the phone tab bar read from here. `label` is a key of the `Shell` messages.
 */
export interface NavItem {
  href: string;
  label:
    | "sections.posts"
    | "sections.snaps"
    | "sections.videos"
    | "nav.popular"
    | "nav.forYou"
    | "nav.following"
    | "nav.newUsers"
    | "nav.communities"
    | "nav.snaps"
    | "nav.videos"
    | "nav.governance"
    | "nav.wallet"
    | "tabs.home"
    | "tabs.communities"
    | "tabs.videos"
    | "tabs.create"
    | "tabs.alerts"
    | "tabs.profile";
  icon: IconComponent;
  /**
   * Whether the item is the current page (or section) for a pathname and, on the home feed, its
   * `?sort=` value (null when there is none or it is unknown yet).
   */
  matches: (pathname: string, sort?: string | null) => boolean;
  /**
   * Left out of the top bar's section switch on phones (below `sm`), where it does not fit beside
   * the other bar controls in every language; the phone tab bar has it.
   */
  widerScreensOnly?: true;
  /** The section switch's entries: the section, whose accent the current pill wears. */
  section?: Section;
}

/** The home feed's tab for a location, or null elsewhere. */
const homeTab = (pathname: string, sort: string | null | undefined) =>
  pathname === routes.home() ? parseFeedTab(ALL_POSTS, sort ?? undefined) : null;

const isSnaps = (pathname: string) => pathname === routes.snaps() || pathname.startsWith(`${routes.snaps()}/`);
const isVideos = (pathname: string) => pathname === routes.videos() || pathname.startsWith(`${routes.videos()}/`);
const isCommunities = (pathname: string) => pathname === routes.communities() || pathname.startsWith("/c/");
/** Both governance pages (its two tabs). */
export const isGovernance = (pathname: string) => pathname === routes.witnesses() || pathname === routes.proposals();

export const SECTION_ITEMS: readonly NavItem[] = [
  { href: routes.home(), label: "sections.posts", icon: PostsIcon, section: "posts", matches: (pathname) => !isSnaps(pathname) && !isVideos(pathname) },
  { href: routes.snaps(), label: "sections.snaps", icon: SnapsIcon, section: "snaps", matches: isSnaps },
  { href: routes.videos(), label: "sections.videos", icon: VideosIcon, section: "videos", matches: isVideos, widerScreensOnly: true },
];

export const FEED_ITEMS: readonly NavItem[] = [
  {
    href: routes.home(),
    label: "nav.popular",
    icon: PopularIcon,
    // Hot and New are the public feed; Following, For you and New users have their own entries.
    matches: (pathname, sort) => {
      const tab = homeTab(pathname, sort);
      return tab !== null && tab !== "following" && tab !== "for-you" && tab !== "new-users";
    },
  },
  {
    href: routes.postsFeed("for-you"),
    label: "nav.forYou",
    icon: ForYouIcon,
    matches: (pathname, sort) => pathname === routes.forYou() || homeTab(pathname, sort) === "for-you",
  },
  {
    href: routes.postsFeed("following"),
    label: "nav.following",
    icon: FollowingIcon,
    matches: (pathname, sort) => pathname === routes.following() || homeTab(pathname, sort) === "following",
  },
  {
    href: routes.newUsersFeed(),
    label: "nav.newUsers",
    icon: NewUsersIcon,
    matches: (pathname, sort) => homeTab(pathname, sort) === "new-users",
  },
];

export const EXPLORE_ITEMS: readonly NavItem[] = [
  { href: routes.communities(), label: "nav.communities", icon: CommunitiesIcon, matches: isCommunities },
  { href: routes.snaps(), label: "nav.snaps", icon: SnapsIcon, matches: isSnaps },
  { href: routes.videos(), label: "nav.videos", icon: VideosIcon, matches: isVideos },
  { href: routes.witnesses(), label: "nav.governance", icon: GovernanceIcon, matches: isGovernance },
];

/**
 * The logged-in reader's own destinations in the left navigation (none when logged out, like the
 * account menu's Saved): their wallet, current on their own wallet page whatever its history filter.
 */
export function personalItems(account: string | null): NavItem[] {
  if (!account) return [];
  const wallet = routes.userWallet(account);
  return [{ href: wallet, label: "nav.wallet", icon: WalletPageIcon, matches: (pathname) => pathname === wallet }];
}

export const TAB_ITEMS: readonly NavItem[] = [
  { href: routes.home(), label: "tabs.home", icon: HomeIcon, matches: (pathname) => pathname === routes.home() },
  { href: routes.videos(), label: "tabs.videos", icon: VideosIcon, matches: isVideos },
  { href: routes.communities(), label: "tabs.communities", icon: CommunitiesIcon, matches: isCommunities },
  { href: routes.createPost(), label: "tabs.create", icon: PlusIcon, matches: (pathname) => pathname === routes.createPost() },
  { href: routes.alerts(), label: "tabs.alerts", icon: AlertsIcon, matches: (pathname) => pathname === routes.alerts() },
  { href: routes.login(), label: "tabs.profile", icon: ProfileIcon, matches: (pathname) => pathname === routes.login() },
];
