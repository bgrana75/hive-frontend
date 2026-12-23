import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { AccountSettings, AccountSettingsSkeleton } from "@/components/auth/account-settings";
import { ContentSettings } from "@/components/content/content-settings";
import { LanguageSettings } from "@/components/locale/language-settings";
import { NotificationSettings } from "@/components/notification/notification-settings";
import { InstallAppSettings } from "@/components/pwa/install-app";
import { PageLayout } from "@/components/shell/page-layout";
import { ReadingPrivacySettings } from "@/components/reading/reading-privacy-settings";
import { VoteWeightSettings } from "@/components/vote/vote-weight-settings";
import { routes } from "@/config/routes";
import { DEFAULT_CONTENT_PREFERENCES } from "@/domain/content/content-preference";
import { getContentPreferences } from "@/domain/content/content-preference.data";
import { getNotificationState } from "@/domain/notification/notification.data";
import { getPersonalise } from "@/domain/reading/reading.data";
import { verifyLinkSettings } from "@/domain/session/session.data";
import { DEFAULT_VOTE_PREFERENCES } from "@/domain/vote/vote";
import { getVotePreferences } from "@/domain/vote/vote.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("title"), robots: { index: false } };
}

/** Account settings: sign-in and link, how actions are signed, voting, notifications, content, privacy, devices. Static shell; the user's part streams in. */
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
  const [voting, notifications, personalise, content] = settings.account
    ? await Promise.all([
        getVotePreferences(settings.account).catch(() => DEFAULT_VOTE_PREFERENCES),
        getNotificationState(settings.account),
        getPersonalise(settings.account).catch(() => true),
        getContentPreferences(settings.account).catch(() => DEFAULT_CONTENT_PREFERENCES),
      ])
    : [null, null, null, null];
  return (
    <AccountSettings
      settings={settings}
      language={<LanguageSettings />}
      install={<InstallAppSettings />}
      voting={voting ? <VoteWeightSettings initial={voting} /> : null}
      notifications={notifications ? <NotificationSettings initial={notifications.settings} /> : null}
      content={content ? <ContentSettings initial={content} /> : null}
      privacy={personalise === null ? null : <ReadingPrivacySettings initial={personalise} />}
    />
  );
}
