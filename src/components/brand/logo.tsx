import { cn } from "cn";

import { BrandMarkIcon } from "@/components/ui/icons";
import { SITE } from "@/config/site";

/**
 * The logo: the mark (the "talking heart", `BRAND_MARK`) in the brand colour beside the wordmark,
 * the site name (`SITE.name`) in the display face. One component for every place the logo shows
 * (the top bar, /dev/ui); sizes live here.
 * - `size`: md (the top bar from `md`) · sm (the top bar on phones) · lg (/dev/ui, the brand sheet).
 * - `markOnly`: the mark without the wordmark. `wordmarkFromLg`: the wordmark from `lg` only (the
 *   top bar, which needs the room for the section switch, Create and the account in every language
 *   on phones and tablets).
 * Decorative: the link or heading around it carries the name.
 */
const SIZES = {
  sm: { mark: "size-6", word: "text-[19px]", gap: "gap-1.5" },
  md: { mark: "size-7", word: "text-[22px]", gap: "gap-2" },
  lg: { mark: "size-12", word: "text-[40px]", gap: "gap-3" },
} as const;

export function Logo({ size = "md", markOnly = false, wordmarkFromLg = false }: { size?: keyof typeof SIZES; markOnly?: boolean; wordmarkFromLg?: boolean }) {
  const look = SIZES[size];
  return (
    <span aria-hidden className={cn("inline-flex items-center", look.gap)} data-slot="logo">
      <BrandMarkIcon className={cn("shrink-0 text-brand", look.mark)} />
      {markOnly ? null : <span className={cn("font-display leading-none font-extrabold tracking-[-0.03em] text-foreground", look.word, wordmarkFromLg && "max-lg:hidden")}>{SITE.name}</span>}
    </span>
  );
}
