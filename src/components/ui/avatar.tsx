"use client";

import { Avatar as AvatarPrimitive } from "@base-ui/react/avatar";

import { initials } from "@/lib/initials";

/** Avatar sizes from the mock-ups: community chip 22px, comment 32px, snap 44px, account 40px; a community or topic page header 64px; a profile header 88px. */
const SIZE = {
  xs: "size-[22px] text-[10px]",
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-11 text-base",
  xl: "size-16 text-xl",
  "2xl": "size-22 text-3xl",
} as const;

export type AvatarProps = {
  /** Image URL; when missing or broken the initials show instead. */
  src?: string | null;
  /** Accessible name and source of the initials (e.g. the account name). */
  name: string;
  size?: keyof typeof SIZE;
  /** Decorative avatars next to the visible name are hidden from assistive tech. */
  decorative?: boolean;
};

export function Avatar({ src, name, size = "md", decorative = false }: AvatarProps) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      aria-hidden={decorative || undefined}
      className={`relative inline-flex shrink-0 overflow-hidden rounded-full bg-accent font-bold text-accent-foreground select-none ${SIZE[size]}`}
    >
      {src ? <AvatarPrimitive.Image src={src} alt={decorative ? "" : name} className="size-full object-cover" /> : null}
      <AvatarPrimitive.Fallback
        className="flex size-full items-center justify-center"
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : name}
      >
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}
