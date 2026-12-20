import { Avatar, type AvatarProps } from "@/components/ui/avatar";
import type { UserRef } from "@/domain/user/user";

/** A user's profile picture (initials when it is missing). The one way a user's avatar is drawn. */
export function UserAvatar({ user, size, decorative }: { user: UserRef } & Pick<AvatarProps, "size" | "decorative">) {
  return <Avatar name={user.name} src={user.avatarUrl} size={size} decorative={decorative} />;
}
