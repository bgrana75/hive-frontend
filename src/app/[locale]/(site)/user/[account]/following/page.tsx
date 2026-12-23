import { getTranslations } from "next-intl/server";

import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { UserListSkeleton } from "@/components/user/user-list";
import { UserListSection } from "@/components/user/user-list-section";

type Props = PageProps<"/[locale]/user/[account]/following">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "following");

/** The accounts this account follows, newest first, each with Follow. */
export default async function ProfileFollowingPage({ params }: Props) {
  const t = await getTranslations("Profile");
  return (
    <ProfileTabFrame error={{ title: t("lists.error.title"), description: t("lists.error.description") }} fallback={<UserListSkeleton />}>
      <List params={params} />
    </ProfileTabFrame>
  );
}

async function List({ params }: Pick<Props, "params">) {
  return <UserListSection account={await profileAccount(params, "following")} list="following" />;
}
