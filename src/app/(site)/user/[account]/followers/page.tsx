import { getTranslations } from "next-intl/server";

import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { UserList, UserListSkeleton } from "@/components/user/user-list";
import { getUserList } from "@/domain/user/user.data";

type Props = PageProps<"/user/[account]/followers">;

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
  const account = await profileAccount(params, "followers");
  const t = await getTranslations("Profile");
  return (
    <>
      <h2 className="px-3 text-base font-semibold sm:px-0">{t("lists.followers.title", { name: account })}</h2>
      <UserList account={account} list="followers" initialPage={await getUserList(account, "followers", null)} />
    </>
  );
}
