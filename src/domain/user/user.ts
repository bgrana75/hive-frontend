import { routes } from "@/config/routes";
import { avatarUrl } from "@/domain/media/media";

/**
 * Users. The full `User` DTO (display name, reputation, about) comes with the user DAL (PLAN 2.1);
 * until then cards carry a `UserRef`: what is known from the account name alone. Pure.
 */
export interface UserRef {
  /** Hive account name. */
  name: string;
  /** Proxied profile picture; may 404 for unknown accounts (Avatar falls back to initials). */
  avatarUrl: string;
  profileUrl: string;
}

/** The ONE place an account name becomes a UserRef. */
export function toUserRef(name: string): UserRef {
  return { name, avatarUrl: avatarUrl(name), profileUrl: routes.user(name) };
}
