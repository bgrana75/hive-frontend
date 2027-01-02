import { getTranslations } from "next-intl/server";

import { AccountGovernance } from "@/components/governance/account-governance";
import { GovernanceRowsSkeleton } from "@/components/governance/governance-skeletons";
import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";

type Props = PageProps<"/[locale]/user/[account]/governance">;

/** Not indexed: lists of other accounts and proposals (isIndexedProfileSection). */
export const generateMetadata = ({ params }: Props) => profileMetadata(params, "governance");

/**
 * A profile's Governance tab (`/@account/governance`): the account's witness votes or proxy, and the
 * proposals it supports. Read by the reader's browser for every reader (docs/HAFSQL_NOTES.md §19, §20):
 * the server makes no chain or HafSQL read for this tab.
 */
export default async function ProfileGovernancePage({ params }: Props) {
  const t = await getTranslations("Profile.governance");
  return (
    <ProfileTabFrame error={{ title: t("error.title"), description: t("error.description") }} fallback={<GovernanceRowsSkeleton label={t("witnesses.loading")} />}>
      <Governance params={params} />
    </ProfileTabFrame>
  );
}

async function Governance({ params }: Pick<Props, "params">) {
  const account = await profileAccount(params, "governance");
  return <AccountGovernance account={account} />;
}
