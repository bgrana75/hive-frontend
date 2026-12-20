import { routes } from "@/config/routes";
import {
  AlertsIcon,
  CommunitiesIcon,
  FollowingIcon,
  ForYouIcon,
  HomeIcon,
  PlusIcon,
  PopularIcon,
  ProfileIcon,
  SnapsIcon,
  type IconComponent,
} from "@/components/ui/icons";

/**
 * Every navigation entry of the shell, in one list: the section switch, the left navigation and
 * the phone tab bar read from here. `label` is a key of the `Shell` messages.
 */
export interface NavItem {
  href: string;
  label:
    | "sections.posts"
    | "sections.snaps"
    | "nav.popular"
    | "nav.forYou"
    | "nav.following"
    | "nav.communities"
    | "nav.snaps"
    | "tabs.home"
    | "tabs.communities"
    | "tabs.create"
    | "tabs.alerts"
    | "tabs.profile";
  icon: IconComponent;
  /** Whether the item is the current page (or section) for a pathname. */
  matches: (pathname: string) => boolean;
}

const isSnaps = (pathname: string) => pathname === routes.snaps() || pathname.startsWith(`${routes.snaps()}/`);
const isCommunities = (pathname: string) => pathname === routes.communities() || pathname.startsWith("/c/");

export const SECTION_ITEMS: readonly NavItem[] = [
  { href: routes.home(), label: "sections.posts", icon: HomeIcon, matches: (pathname) => !isSnaps(pathname) },
  { href: routes.snaps(), label: "sections.snaps", icon: SnapsIcon, matches: isSnaps },
];

export const FEED_ITEMS: readonly NavItem[] = [
  { href: routes.home(), label: "nav.popular", icon: PopularIcon, matches: (pathname) => pathname === routes.home() },
  { href: routes.forYou(), label: "nav.forYou", icon: ForYouIcon, matches: (pathname) => pathname === routes.forYou() },
  {
    href: routes.following(),
    label: "nav.following",
    icon: FollowingIcon,
    matches: (pathname) => pathname === routes.following(),
  },
];

export const EXPLORE_ITEMS: readonly NavItem[] = [
  { href: routes.communities(), label: "nav.communities", icon: CommunitiesIcon, matches: isCommunities },
  { href: routes.snaps(), label: "nav.snaps", icon: SnapsIcon, matches: isSnaps },
];

export const TAB_ITEMS: readonly NavItem[] = [
  { href: routes.home(), label: "tabs.home", icon: HomeIcon, matches: (pathname) => pathname === routes.home() },
  { href: routes.communities(), label: "tabs.communities", icon: CommunitiesIcon, matches: isCommunities },
  { href: routes.createPost(), label: "tabs.create", icon: PlusIcon, matches: (pathname) => pathname === routes.createPost() },
  { href: routes.alerts(), label: "tabs.alerts", icon: AlertsIcon, matches: (pathname) => pathname === routes.alerts() },
  { href: routes.login(), label: "tabs.profile", icon: ProfileIcon, matches: (pathname) => pathname === routes.login() },
];
