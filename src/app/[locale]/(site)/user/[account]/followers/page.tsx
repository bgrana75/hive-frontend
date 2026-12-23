import { getTranslations } from "next-intl/server";

import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { UserListSkeleton } from "@/components/user/user-list";
import { UserListSection } from "@/components/user/user-list-section";

type Props = PageProps<"/[locale]/user/[account]/followers">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "followers");

/** The accounts following this account, newest first, each with Follow. */
export default async function ProfileFollowersPage({ params }: Props) {
  const t = await getTranslations("Profile");
  return (
    <ProfileTabFrame error={{ title: t("lists.error.title"), description: t("lists.error.description") }} fallback={<UserListSkeleton />}>
      <List params={params} />
    </ProfileTabFrame>
  );
}

async function List({ params }: Pick<Props, "params">) {
  return <UserListSection account={await profileAccount(params, "followers")} list="followers" />;
}
