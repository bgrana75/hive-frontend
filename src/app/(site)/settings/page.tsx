import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { AccountSettings, AccountSettingsSkeleton } from "@/components/auth/account-settings";
import { NotificationSettings } from "@/components/notification/notification-settings";
import { PageLayout } from "@/components/shell/page-layout";
import { routes } from "@/config/routes";
import { VoteWeightSettings } from "@/components/vote/vote-weight-settings";
import { getNotificationState } from "@/domain/notification/notification.data";
import { verifyLinkSettings } from "@/domain/session/session.data";
import { DEFAULT_VOTE_PREFERENCES } from "@/domain/vote/vote";
import { getVotePreferences } from "@/domain/vote/vote.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("title"), robots: { index: false } };
}

/** Account settings: sign-in and link, how actions are signed, voting, notifications, devices. Static shell; the user's part streams in. */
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
  const [voting, notifications] = settings.account
    ? await Promise.all([getVotePreferences(settings.account).catch(() => DEFAULT_VOTE_PREFERENCES), getNotificationState(settings.account)])
    : [null, null];
  return (
    <AccountSettings
      settings={settings}
      voting={voting ? <VoteWeightSettings initial={voting} /> : null}
      notifications={notifications ? <NotificationSettings initial={notifications.settings} /> : null}
    />
  );
}
