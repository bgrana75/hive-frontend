import { getTranslations } from "next-intl/server";

import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { UserList, UserListSkeleton } from "@/components/user/user-list";
import { getUserList } from "@/domain/user/user.data";

type Props = PageProps<"/user/[account]/following">;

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
  const account = await profileAccount(params, "following");
  const t = await getTranslations("Profile");
  return (
    <>
      <h2 className="px-3 text-base font-semibold sm:px-0">{t("lists.following.title", { name: account })}</h2>
      <UserList account={account} list="following" initialPage={await getUserList(account, "following", null)} />
    </>
  );
}
