import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { CONTROL_SIZE } from "@/components/ui/control";
import type { IconComponent } from "@/components/ui/icons";

/**
 * Site navigation between pages: links, never buttons, with `aria-current="page"` on the active
 * one. (Tabs are for switching views inside one page.) Shapes from the approved mock-ups, plus NavTabs:
 * - NavPills: the Posts / Snaps segmented switch in the top bar.
 * - NavList + NavListItem: the left navigation (desktop).
 * - TabBar + TabBarItem: the bottom tab bar (phones).
 */

type NavLinkProps = Omit<ComponentProps<typeof Link>, "className" | "aria-current"> & {
  /** The current page: highlighted and announced as such. */
  active?: boolean;
};

/** A segmented group of links on a sunken track. */
export function NavPills({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} data-slot="nav-pills">
      <ul className="flex gap-0.5 rounded-full bg-background p-1">{children}</ul>
    </nav>
  );
}

export function NavPill({ active = false, ...props }: NavLinkProps) {
  return (
    <li className="flex">
      <Link
        aria-current={active ? "page" : undefined}
        className={`focus-ring inline-flex items-center rounded-full px-4 font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground ${CONTROL_SIZE.sm.height} ${CONTROL_SIZE.md.text}`}
        {...props}
      />
    </li>
  );
}

/**
 * A row of page tabs that are links (a profile's Posts / Snaps / Comments …), in the pill look of
 * Tabs (the selected one has the card surface and a border). Scrolls sideways on a narrow screen
 * instead of wrapping, so the row keeps one height.
 */
export function NavTabs({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} data-slot="nav-tabs" className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
      <ul className="flex w-max items-center gap-1.5 py-0.5">{children}</ul>
    </nav>
  );
}

export function NavTab({ active = false, ...props }: NavLinkProps) {
  return (
    <li className="flex">
      <Link
        aria-current={active ? "page" : undefined}
        className={`focus-ring inline-flex items-center rounded-full border border-transparent px-3.5 font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:text-foreground ${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text}`}
        {...props}
      />
    </li>
  );
}

/** A vertical list of links with optional group headings (NavListGroup). */
export function NavList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} data-slot="nav-list" className="flex flex-col gap-4">
      {children}
    </nav>
  );
}

export function NavListGroup({ heading, children }: { heading?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      {heading ? (
        <h2 className="px-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{heading}</h2>
      ) : null}
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  );
}

/** `icon` for the fixed entries; `leading` for an entry with its own picture (a joined community's avatar). */
export function NavListItem({
  active = false,
  icon: Icon,
  leading,
  children,
  ...props
}: NavLinkProps & { icon?: IconComponent; leading?: ReactNode }) {
  return (
    <li>
      <Link
        aria-current={active ? "page" : undefined}
        className={`focus-ring flex items-center gap-2.5 rounded-lg border border-transparent px-3 font-medium transition-colors hover:bg-accent aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:font-semibold [&_svg]:size-[18px] [&_svg]:text-muted-foreground ${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text}`}
        {...props}
      >
        {Icon ? <Icon aria-hidden /> : leading}
        {children}
      </Link>
    </li>
  );
}

/** The phone bottom bar: equal-width icon + label links. */
export function TabBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} data-slot="tab-bar" className="border-t border-border bg-card pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <ul className="flex">{children}</ul>
    </nav>
  );
}

/** `badge`: a CountBadge shown on the icon's corner (unread notifications on Alerts). */
export function TabBarItem({ active = false, icon: Icon, badge, children, ...props }: NavLinkProps & { icon: IconComponent; badge?: ReactNode }) {
  return (
    <li className="flex flex-1">
      <Link
        aria-current={active ? "page" : undefined}
        className="focus-ring relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground aria-[current=page]:text-foreground [&_svg]:size-[22px]"
        {...props}
      >
        <Icon aria-hidden />
        {children}
        {/* After the label, so it is read "Alerts, 3 unread"; drawn on the icon's top right corner. */}
        {badge ? <span className="absolute top-1.5 left-1/2 ml-1 flex">{badge}</span> : null}
      </Link>
    </li>
  );
}
