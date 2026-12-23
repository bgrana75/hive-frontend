"use client";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { useSession } from "@/components/auth/session-provider";
import { Button } from "@/components/ui/button";

import type { FlagKind } from "./flag-store";
import { useFlag } from "./posting-provider";

export type RelationButtonProps = {
  kind: FlagKind;
  /** The account to follow, or the community (hive-NNNNNN) to join. */
  target: string;
  /** Text when off ("Follow") and on ("Following"). */
  offLabel: string;
  onLabel: string;
  /** The variant when off; on is always secondary. */
  variant?: "primary" | "secondary";
  size?: "md" | "sm";
};

/**
 * The one on/off relation button (Follow, Join): logged out it opens login and continues after it;
 * logged in it shows the viewer's state (read in the page's one batched viewer-state request,
 * "off" while unknown) and toggles it optimistically through the posting switch, rolling back on
 * failure. Hidden when the target is the viewer themselves.
 */
export function RelationButton(props: RelationButtonProps) {
  const session = useSession();
  // Not even asked about: following yourself is not a thing.
  if (props.kind === "follow" && session?.account === props.target) return null;
  return <RelationToggle {...props} />;
}

function RelationToggle({ kind, target, ...look }: RelationButtonProps) {
  const requireLogin = useRequireLogin();
  const flag = useFlag(kind, target);
  return (
    <RelationToggleButton
      {...look}
      on={flag.on}
      pending={flag.pending}
      onClick={requireLogin(kind === "follow" ? "follow" : "join", (current) => void flag.toggle(current))}
    />
  );
}

export type RelationToggleButtonProps = Omit<RelationButtonProps, "kind" | "target"> & {
  on: boolean;
  pending?: boolean;
  onClick?: () => void;
};

/** The look of Follow / Join: "off" in the given variant, "on" as a pressed secondary button. Presentational. */
export function RelationToggleButton({ on, pending = false, onClick, offLabel, onLabel, variant = "secondary", size = "md" }: RelationToggleButtonProps) {
  return (
    <Button
      variant={on ? "secondary" : variant}
      size={size}
      aria-pressed={on}
      aria-busy={pending || undefined}
      disabled={pending}
      focusableWhenDisabled
      data-slot="relation-button"
      onClick={onClick}
    >
      {on ? onLabel : offLabel}
    </Button>
  );
}
