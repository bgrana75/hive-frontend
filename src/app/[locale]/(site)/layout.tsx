import { AppShell } from "@/components/shell/app-shell";

/** Every page of the site renders inside the app shell. (/dev/ui stays outside it.) */
export default function SiteLayout({ children }: LayoutProps<"/[locale]">) {
  return <AppShell>{children}</AppShell>;
}
