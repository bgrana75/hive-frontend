import { cn } from "cn";
import Link from "next/link";
import type { ComponentProps, MouseEvent, ReactNode } from "react";

import { CONTROL_SIZE, type ControlSize } from "@/components/ui/control";
import { ChevronDownIcon, type IconComponent } from "@/components/ui/icons";
import { LinkPending } from "@/components/ui/link-pending";
import { ScrollRowNav } from "@/components/ui/scroll-row";

/**
 * Site navigation between pages: links, never buttons, with `aria-current="page"` on the active
 * one. Shapes from the approved mock-ups, plus NavTabs / LinkTabs:
 * - NavPills: the Posts / Snaps segmented switch in the top bar.
 * - NavTabs + NavTab, or LinkTabs from a list: a row of pill tabs that are links (a profile's
 *   tabs, a feed's sorts, search tabs: any choice that lives in the URL).
 * - NavList + NavListItem: the left navigation (desktop).
 * - TabBar + TabBarItem: the bottom tab bar (phones).
 *
 * Every link answers a press at once (CLAUDE.md §5): until its page is shown it looks current and
 * breathes (`LinkPending`, `useLinkStatus`), the current link of the same group steps back, and the
 * shell's progress bar hears of it. (Tabs, in tabs.tsx, are for views inside one page.)
 */

type NavLinkProps = Omit<ComponentProps<typeof Link>, "className" | "aria-current"> & {
  /** The current page: highlighted and announced as such. */
  active?: boolean;
};

/** The href LinkPending reports (an object href is not reported). */
const hrefOf = (href: NavLinkProps["href"]) => (typeof href === "string" ? href : null);

/** A segmented group of links on a sunken track. */
export function NavPills({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} data-slot="nav-pills">
      <ul className="group/nav flex gap-0.5 rounded-full bg-background p-1">{children}</ul>
    </nav>
  );
}

/** The three sections, each with its accent (`--section-*` in globals.css). */
export type Section = "posts" | "snaps" | "videos";

/**
 * `widerScreensOnly`: left out below `sm` (a section the phone reaches from its tab bar).
 * `section` + `icon`: the section's accent and icon; the current pill takes the accent's soft surface
 * and colour, the icon shows from `sm` (phones keep the bare labels and a tighter padding: room).
 */
export function NavPill({
  active = false,
  widerScreensOnly = false,
  section,
  icon: Icon,
  children,
  ...props
}: NavLinkProps & { widerScreensOnly?: boolean; section?: Section; icon?: IconComponent }) {
  return (
    <li className={widerScreensOnly ? "hidden sm:flex" : "flex"} data-section={section}>
      <Link
        aria-current={active ? "page" : undefined}
        className={cn(
          "focus-ring press-sink inline-flex items-center gap-1.5 rounded-full px-3 font-semibold whitespace-nowrap text-muted-foreground sm:px-4 hover:text-foreground aria-[current=page]:bg-section-muted aria-[current=page]:text-section [&_svg]:size-4",
          "has-[[data-pending]]:pending-pulse has-[[data-pending]]:bg-section-muted has-[[data-pending]]:text-section",
          "group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:bg-transparent group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:text-muted-foreground",
          CONTROL_SIZE.sm.height,
          CONTROL_SIZE.md.text,
        )}
        {...props}
      >
        {Icon ? <Icon aria-hidden className="max-sm:hidden" /> : null}
        {children}
        <LinkPending href={hrefOf(props.href)} />
      </Link>
    </li>
  );
}

const TABS_OVERFLOW = {
  /**
   * One line that scrolls sideways when the tabs do not fit (a profile's tabs, the search tabs); the
   * current one is scrolled into view.
   */
  scroll: { nav: "-mx-1 overflow-x-auto overscroll-x-contain px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", list: "w-max" },
  /** Pills that do not fit go to the next line (a feed's sorts). */
  wrap: { nav: "", list: "flex-wrap" },
} as const;

/**
 * The two looks of a row of link tabs:
 * - `pill`: the pill look of Tabs (the selected one has the card surface and a border): sorts,
 *   filters, a section's secondary choices.
 * - `bar`: a section's primary navigation as the bottom row of its header card (a profile's
 *   tabs): plain labels, the current one in the text colour over a 2px rule on the card's edge.
 */
export type NavTabsVariant = "pill" | "bar";

const NAV_TABS_LIST: Readonly<Record<NavTabsVariant, string>> = { pill: "gap-1.5 py-0.5", bar: "gap-1" };

/** A row of page tabs that are links (see NavTabsVariant). With `overflow="scroll"` the current one is kept in view. */
export function NavTabs({
  label,
  overflow = "scroll",
  variant = "pill",
  children,
}: {
  label: string;
  overflow?: keyof typeof TABS_OVERFLOW;
  variant?: NavTabsVariant;
  children: ReactNode;
}) {
  const list = <ul className={cn("group/nav flex items-center", NAV_TABS_LIST[variant], TABS_OVERFLOW[overflow].list)}>{children}</ul>;
  return overflow === "scroll" ? (
    <ScrollRowNav aria-label={label} data-slot="nav-tabs" className={TABS_OVERFLOW[overflow].nav}>
      {list}
    </ScrollRowNav>
  ) : (
    <nav aria-label={label} data-slot="nav-tabs" className={TABS_OVERFLOW[overflow].nav}>
      {list}
    </nav>
  );
}

/** A tab's side padding per size, as Button's (md 14px, sm 10px): a row of small tabs stays compact. */
const NAV_TAB_PADDING: Readonly<Record<ControlSize, string>> = { md: "px-3.5", sm: "px-2.5" };

/**
 * `section`: a pill whose current state wears the page's section accent (`--section`: its soft surface
 * and colour) instead of the card: the feed's own tab rows (Posts' sorts, Snaps' Latest), so each
 * section is recognisable at a glance. Everything else keeps the neutral pill.
 */
const SECTION_PILL = cn(
  "rounded-full border border-transparent aria-[current=page]:bg-section-muted aria-[current=page]:text-section",
  "has-[[data-pending]]:bg-section-muted has-[[data-pending]]:text-section",
  "group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:bg-transparent group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:text-muted-foreground",
);

const NAV_TAB_LOOK: Readonly<Record<NavTabsVariant, string>> = {
  pill: cn(
    "rounded-full border border-transparent aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:text-foreground",
    "has-[[data-pending]]:border-border has-[[data-pending]]:bg-card has-[[data-pending]]:text-foreground",
    "group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:border-transparent group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:bg-transparent group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:text-muted-foreground",
  ),
  bar: cn(
    "h-12 rounded-t-md border-y-2 border-transparent aria-[current=page]:border-b-foreground aria-[current=page]:text-foreground",
    "has-[[data-pending]]:border-b-foreground has-[[data-pending]]:text-foreground",
    "group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:border-b-transparent group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:text-muted-foreground",
  ),
};

export function NavTab({
  active = false,
  size = "md",
  variant = "pill",
  tone = "neutral",
  children,
  ...props
}: NavLinkProps & { size?: ControlSize; variant?: NavTabsVariant; tone?: "neutral" | "section" }) {
  return (
    <li className="flex">
      <Link
        // A tab that keeps the scroll: the shell does not put the new page at the top either.
        data-keep-scroll={props.scroll === false ? "" : undefined}
        aria-current={active ? "page" : undefined}
        className={cn(
          "focus-ring inline-flex items-center font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground has-[[data-pending]]:pending-pulse",
          variant === "pill" ? "press-sink" : "transition-colors",
          variant === "pill" && tone === "section" ? SECTION_PILL : NAV_TAB_LOOK[variant],
          variant === "pill" && CONTROL_SIZE[size].height,
          CONTROL_SIZE[size].text,
          NAV_TAB_PADDING[size],
        )}
        {...props}
      >
        {children}
        <LinkPending href={hrefOf(props.href)} />
      </Link>
    </li>
  );
}

export type LinkTab<T extends string> = { value: T; href: string; label: ReactNode };

/**
 * NavTabs from a list: the choice is the URL (a feed's sort, a search tab, a filter), so each tab is
 * a link (prefetched, opens in a new tab, the back button undoes it) and the pressed one shows at
 * once. `current` is null while the page does not know it yet (none selected). Tabs keep the scroll
 * position. `onSelect` replaces navigation (the /dev/ui demos). `tone="section"`: the current pill in the
 * page's section accent (a section's own feed tabs, see SECTION_PILL).
 */
export function LinkTabs<T extends string>({
  label,
  tabs,
  current,
  size = "md",
  overflow = "wrap",
  tone = "neutral",
  onSelect,
}: {
  label: string;
  tabs: readonly LinkTab<T>[];
  current: T | null;
  size?: ControlSize;
  overflow?: keyof typeof TABS_OVERFLOW;
  tone?: "neutral" | "section";
  onSelect?: (value: T) => void;
}) {
  const select = onSelect
    ? (value: T) => (event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        onSelect(value);
      }
    : () => undefined;
  return (
    <NavTabs label={label} overflow={overflow}>
      {tabs.map((tab) => (
        <NavTab key={tab.value} href={tab.href} active={tab.value === current} size={size} tone={tone} scroll={false} onClick={select(tab.value)}>
          {tab.label}
        </NavTab>
      ))}
    </NavTabs>
  );
}

/** A vertical list of links with optional group headings (NavListGroup). */
export function NavList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} data-slot="nav-list" className="group/nav flex flex-col gap-4">
      {children}
    </nav>
  );
}

/**
 * A group of the left navigation. `heading`: its title. `collapse`: the heading becomes a toggle that
 * folds the group away (`aria-expanded`), for a group of the viewer's own whose length varies (Your
 * communities); the caller keeps the state (remembered per device).
 */
export function NavListGroup({
  heading,
  collapse,
  children,
}: {
  heading?: string;
  collapse?: { open: boolean; onToggle: () => void; id: string };
  children: ReactNode;
}) {
  const headingClass = "px-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase";
  return (
    <div className="flex flex-col gap-1">
      {heading && collapse ? (
        <h2>
          <button
            type="button"
            aria-expanded={collapse.open}
            aria-controls={collapse.id}
            onClick={collapse.onToggle}
            className={cn(
              headingClass,
              "focus-ring flex w-full cursor-pointer items-center justify-between rounded-md pt-1 transition-colors hover:text-foreground [&_svg]:size-4 [&_svg]:transition-transform aria-expanded:[&_svg]:rotate-180",
            )}
          >
            {heading}
            <ChevronDownIcon aria-hidden />
          </button>
        </h2>
      ) : heading ? (
        <h2 className={headingClass}>{heading}</h2>
      ) : null}
      {collapse && !collapse.open ? null : (
        <ul id={collapse?.id} className="flex flex-col gap-0.5">
          {children}
        </ul>
      )}
    </div>
  );
}

/** A quiet in-place action at the end of a navigation group ("Show all", "Show fewer"): a button styled as a muted entry. */
export function NavListButton({ onClick, expanded, children }: { onClick: () => void; expanded?: boolean; children: ReactNode }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-expanded={expanded}
        className={cn(
          "focus-ring flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
          CONTROL_SIZE.sm.height,
          CONTROL_SIZE.sm.text,
        )}
      >
        {children}
      </button>
    </li>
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
        className={cn(
          "focus-ring flex items-center gap-2.5 rounded-lg px-3 font-medium transition-colors hover:bg-accent aria-[current=page]:bg-brand-muted aria-[current=page]:font-semibold [&_svg]:size-[18px] [&_svg]:text-muted-foreground aria-[current=page]:[&_svg]:text-brand",
          "has-[[data-pending]]:pending-pulse has-[[data-pending]]:bg-brand-muted has-[[data-pending]]:font-semibold has-[[data-pending]]:[&_svg]:text-brand",
          "group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:bg-transparent group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:font-medium group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:[&_svg]:text-muted-foreground",
          CONTROL_SIZE.md.height,
          CONTROL_SIZE.md.text,
        )}
        {...props}
      >
        {Icon ? <Icon aria-hidden /> : leading}
        {children}
        <LinkPending href={hrefOf(props.href)} />
      </Link>
    </li>
  );
}

/** The phone bottom bar: equal-width icon + label links. */
export function TabBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} data-slot="tab-bar" className="border-t border-border bg-card pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <ul className="group/nav flex">{children}</ul>
    </nav>
  );
}

/** `badge`: a CountBadge shown on the icon's corner (unread notifications on Alerts). */
export function TabBarItem({ active = false, icon: Icon, badge, children, ...props }: NavLinkProps & { icon: IconComponent; badge?: ReactNode }) {
  return (
    <li className="flex flex-1">
      <Link
        aria-current={active ? "page" : undefined}
        className={cn(
          "focus-ring relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground aria-[current=page]:text-foreground aria-[current=page]:[&_svg]:text-brand [&_svg]:size-[22px]",
          "has-[[data-pending]]:pending-pulse has-[[data-pending]]:text-foreground has-[[data-pending]]:[&_svg]:text-brand",
          "group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:text-muted-foreground group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:[&_svg]:text-muted-foreground",
        )}
        {...props}
      >
        <Icon aria-hidden />
        {children}
        {/* After the label, so it is read "Alerts, 3 unread"; drawn on the icon's top right corner. */}
        {badge ? <span className="absolute top-1.5 left-1/2 ml-1 flex">{badge}</span> : null}
        <LinkPending href={hrefOf(props.href)} />
      </Link>
    </li>
  );
}
