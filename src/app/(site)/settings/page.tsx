import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { AccountSettings, AccountSettingsSkeleton } from "@/components/auth/account-settings";
import { NotificationSettings } from "@/components/notification/notification-settings";
import { PageLayout } from "@/components/shell/page-layout";
import { ReadingPrivacySettings } from "@/components/reading/reading-privacy-settings";
import { VoteWeightSettings } from "@/components/vote/vote-weight-settings";
import { routes } from "@/config/routes";
import { getNotificationState } from "@/domain/notification/notification.data";
import { getPersonalise } from "@/domain/reading/reading.data";
import { verifyLinkSettings } from "@/domain/session/session.data";
import { DEFAULT_VOTE_PREFERENCES } from "@/domain/vote/vote";
import { getVotePreferences } from "@/domain/vote/vote.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("title"), robots: { index: false } };
}

/** Account settings: sign-in and link, how actions are signed, voting, notifications, privacy, devices. Static shell; the user's part streams in. */
export default function SettingsPage() {
  return (
    <PageLayout>
      <Suspense fallback={<AccountSettingsSkeleton />}>
        <Settings />
      </Suspense>
    </PageLayout>
  );
}

async function Settings() {
  const settings = await verifyLinkSettings(routes.settings());
  const [voting, notifications, personalise] = settings.account
    ? await Promise.all([
        getVotePreferences(settings.account).catch(() => DEFAULT_VOTE_PREFERENCES),
        getNotificationState(settings.account),
        getPersonalise(settings.account).catch(() => true),
      ])
    : [null, null, null];
  return (
    <AccountSettings
      settings={settings}
      voting={voting ? <VoteWeightSettings initial={voting} /> : null}
      notifications={notifications ? <NotificationSettings initial={notifications.settings} /> : null}
      privacy={personalise === null ? null : <ReadingPrivacySettings initial={personalise} />}
    />
  );
}
