import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { BrowserPermalink } from "@/components/post/browser-permalink";
import { PageLayout } from "@/components/shell/page-layout";

/**
 * The post shell (docs/HAFSQL_NOTES.md §20): fully static, served by the proxy in place of a
 * permalink our mirror does not hold, for an anonymous reader. The browser reads the post named in
 * the address bar from public Hive API nodes. Never indexed (the proxy also sends noindex and the
 * canonical URL).
 */
export default function PostShellPage() {
  return (
    <PageLayout>
      <BrowserPermalink />
    </PageLayout>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("ChainRead");
  return { title: t("shellTitle"), robots: { index: false, follow: true } };
}
