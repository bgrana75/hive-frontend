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
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Ellipsis,
  Gift,
  Heart,
  Image,
  Inbox,
  Info,
  LoaderCircle,
  MessageCircle,
  Moon,
  OctagonX,
  Plus,
  Search,
  Share,
  Sun,
  TriangleAlert,
  X,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

export type IconComponent = LucideIcon;
export type IconProps = LucideProps;

export {
  Heart as LikeIcon,
  MessageCircle as ReplyIcon,
  Gift as TipIcon,
  Bookmark as SaveIcon,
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
};
