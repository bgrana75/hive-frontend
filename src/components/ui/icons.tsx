/**
 * The one icon module. Every icon in the app is imported from here, by what it means, never from
 * lucide-react directly and never as inline SVG (both are lint errors elsewhere). Swapping an icon
 * or the whole set is an edit to this file.
 *
 * Icons are decorative by default (lucide sets aria-hidden); the control around them carries the
 * accessible name. Size comes from the control (`[&_svg]:size-*`), not from the icon.
 */
import {
  ArrowDown,
  Newspaper,
  GalleryVertical,
  Rows3,
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowUpRight,
  Bell,
  PiggyBank,
  Send,
  Zap,
  ArrowUp,
  Bold,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Clapperboard,
  Volume2,
  VolumeX,
  Wallet,
  Ellipsis,
  EyeOff,
  History,
  Flame,
  Gift,
  Hash,
  Heart,
  House,
  ExternalLink,
  Link2,
  Settings,
  ShieldCheck,
  Image,
  Inbox,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  Info,
  Italic,
  Link,
  Pencil,
  Pin,
  MapPin,
  CalendarDays,
  Quote,
  Trash2,
  LoaderCircle,
  MessageCircle,
  MessagesSquare,
  Moon,
  OctagonX,
  Plus,
  Search,
  Share,
  Sparkles,
  Sprout,
  Sun,
  TriangleAlert,
  User,
  UserCheck,
  Users,
  X,
  AtSign,
  CheckCheck,
  Coins,
  HandCoins,
  Repeat2,
  Forward,
  UserPlus,
  Heading,
  Strikethrough,
  Code,
  SquareCode,
  Table,
  SeparatorHorizontal,
  List,
  ListOrdered,
  TextAlignCenter,
  ImagePlus,
  Columns2,
  Upload,
  Download,
  SquarePlus,
  RotateCcw,
  Landmark,
  UserRoundCog,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

import { BRAND_MARK } from "@/components/brand/brand-mark";

export type IconComponent = LucideIcon;
export type IconProps = LucideProps;

export {
  Landmark as GovernanceIcon,
  UserRoundCog as ProxyIcon,
  Heart as LikeIcon,
  MessageCircle as ReplyIcon,
  Gift as TipIcon,
  Bookmark as SaveIcon,
  History as RecentlySeenIcon,
  Share as ShareIcon,
  ArrowUp as UpvoteIcon,
  ArrowDown as DownvoteIcon,
  Search as SearchIcon,
  X as CloseIcon,
  Check as CheckIcon,
  ChevronDown as ChevronDownIcon,
  ChevronUp as ChevronUpIcon,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronRightIcon,
  Ellipsis as MoreIcon,
  LoaderCircle as SpinnerIcon,
  Info as InfoIcon,
  CircleCheck as SuccessIcon,
  TriangleAlert as WarningIcon,
  OctagonX as ErrorIcon,
  Inbox as EmptyIcon,
  Image as ImageIcon,
  Moon as NightIcon,
  Sun as LightIcon,
  Plus as PlusIcon,
  House as HomeIcon,
  Users as CommunitiesIcon,
  Bell as AlertsIcon,
  User as ProfileIcon,
  Flame as PopularIcon,
  Sparkles as ForYouIcon,
  Sprout as NewUsersIcon,
  UserCheck as FollowingIcon,
  MessagesSquare as SnapsIcon,
  Clapperboard as VideosIcon,
  Volume2 as SoundOnIcon,
  VolumeX as SoundOffIcon,
  Hash as TopicIcon,
  EyeOff as HiddenIcon,
  LogOut as LogOutIcon,
  MonitorSmartphone as AllDevicesIcon,
  ExternalLink as ExternalLinkIcon,
  KeyRound as WalletIcon,
  Wallet as WalletPageIcon,
  Settings as SettingsIcon,
  Link2 as LinkAccountIcon,
  ShieldCheck as AuthorityIcon,
  Bold as BoldIcon,
  Italic as ItalicIcon,
  Link as LinkIcon,
  Quote as QuoteIcon,
  Heading as HeadingIcon,
  Strikethrough as StrikethroughIcon,
  Code as InlineCodeIcon,
  SquareCode as CodeBlockIcon,
  Table as TableIcon,
  SeparatorHorizontal as RuleIcon,
  List as BulletListIcon,
  ListOrdered as NumberedListIcon,
  TextAlignCenter as CenterIcon,
  ImagePlus as InsertImageIcon,
  Columns2 as SideBySideIcon,
  Upload as UploadIcon,
  Pencil as EditIcon,
  Trash2 as DeleteIcon,
  Pin as PinnedIcon,
  MapPin as LocationIcon,
  CalendarDays as JoinedIcon,
  AtSign as MentionIcon,
  Repeat2 as ReblogIcon,
  Forward as CrossPostIcon,
  UserPlus as NewFollowerIcon,
  Coins as TransferIcon,
  HandCoins as DelegationIcon,
  CheckCheck as MarkReadIcon,
  Send as SendIcon,
  Zap as PowerUpIcon,
  ArrowDownToLine as PowerDownIcon,
  PiggyBank as SavingsIcon,
  Coins as RewardIcon,
  ArrowDownLeft as IncomingIcon,
  ArrowUpRight as OutgoingIcon,
  Download as InstallIcon,
  SquarePlus as AddToHomeScreenIcon,
  Clapperboard as InsertVideoIcon,
  RotateCcw as RetryIcon,
  GalleryVertical as CardViewIcon,
  Rows3 as CompactViewIcon,
  Newspaper as PostsIcon,
  ArrowUp as NewerIcon,
};

/**
 * The HiveBR mark (the "talking heart"): its one geometry is `BRAND_MARK` in
 * src/components/brand/brand-mark.ts; this draws it for the UI, filled with `currentColor` (the
 * caller's text colour: `text-brand` for the logo, any token for a one-colour use). Size from the
 * caller's `[&_svg]` or `size-*` like every icon. Decorative unless given a `title` by its caller's label.
 */
export function BrandMarkIcon(props: Omit<React.SVGProps<SVGSVGElement>, "viewBox" | "fill">) {
  return (
    <svg viewBox={BRAND_MARK.viewBox} aria-hidden focusable="false" {...props}>
      <path fill="currentColor" d={BRAND_MARK.path} />
    </svg>
  );
}

/**
 * Google's "G" logo, for the "Continue with Google" button only (Google's sign-in branding: the
 * standard four-colour mark, unaltered). Its colours are brand constants in globals.css
 * (`--brand-google-*`), the same in both themes.
 */
export function GoogleLogoIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden focusable="false" {...props}>
      <path
        fill="var(--brand-google-red)"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="var(--brand-google-blue)"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="var(--brand-google-yellow)"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="var(--brand-google-green)"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
