import { Avatar, type AvatarProps } from "@/components/ui/avatar";
import type { CommunityRef } from "@/domain/community/community";

/** A community's picture (initials of its title when missing). */
export function CommunityAvatar({
  community,
  size,
  decorative,
}: { community: CommunityRef } & Pick<AvatarProps, "size" | "decorative">) {
  return <Avatar name={community.title} src={community.avatarUrl} size={size} decorative={decorative} />;
}
