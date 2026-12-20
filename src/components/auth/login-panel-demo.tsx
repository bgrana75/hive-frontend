"use client";

import { useTranslations } from "next-intl";

import { toast } from "@/components/ui/toast";

import { LoginPanel } from "./login-panel";

/** The real login panel for /dev/ui: a successful login only says so (the page stays). */
export function LoginPanelDemo() {
  const t = useTranslations("Login");
  return <LoginPanel onSuccess={(session) => toast.success(t("already", { name: session.account }))} />;
}
