"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AuthorKe } from "@/domain/user/user";
import { loadAuthorKe } from "@/domain/user/user.actions";

/** Hover delay before the details open (a pointer passing over a card opens nothing). */
const OPEN_DELAY_MS = 250;

/**
 * KE ratios read in this tab, per account: every badge of one author shares one read. A failed read
 * is forgotten, so the next opening asks again.
 */
const keReads = new Map<string, Promise<AuthorKe | null>>();

function readKe(account: string): Promise<AuthorKe | null> {
  let read = keReads.get(account);
  if (!read) {
    read = loadAuthorKe(account).then(
      (result) => (result.success ? result.data : null),
      () => null,
    );
    read.then((value) => (value ? undefined : keReads.delete(account)));
    keReads.set(account, read);
  }
  return read;
}

/** Forgets every read (tests). */
export function forgetKeReads() {
  keReads.clear();
}

export type KeState = { status: "idle" | "loading" | "failed" } | { status: "done"; ke: number | null };

/**
 * An author's Hive reputation in a small quiet pill after their name (the `xs` muted Badge, owner
 * 2026-12-28), in the reader's number format. The pill is inline and led by its text, so the number
 * sits on the line's baseline (META_LINE) and the 18px pill stays inside the 22px line. Not a link.
 *
 * Hovering it, focusing it from the keyboard, or tapping it (touch) opens a small panel: "Reputation
 * 72" and the account's KE ratio ("KE 1.34", `keRatio`), read then and only then (`loadAuthorKe`,
 * cached an hour per account on the server and once per tab here), never while a list renders. While
 * it loads the panel says so; when the read fails, or the ratio is undefined (no HP), only the
 * reputation line shows. Display only: the score comes from the DTO (`reputationScore`) and the badge
 * is left out by the caller when unknown, never a placeholder.
 */
export function ReputationScore({ score, account }: { score: number; account: string }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  const label = t("reputationLabel", { score });
  const [open, setOpen] = useState(false);
  const [ke, setKe] = useState<KeState>({ status: "idle" });

  const change = (next: boolean) => {
    setOpen(next);
    if (!next || ke.status === "loading" || ke.status === "done") return;
    setKe({ status: "loading" });
    void readKe(account).then((value) => setKe(value ? { status: "done", ke: value.ke } : { status: "failed" }));
  };
  // Keyboard focus opens it like a hover; the focus a press brings (mouse, tap) is left to the press
  // itself, which toggles it.
  const pressing = useRef(false);
  const focus = () => {
    if (!pressing.current) change(true);
    pressing.current = false;
  };

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger
        openOnHover
        delay={OPEN_DELAY_MS}
        nativeButton={false}
        onPointerDown={() => {
          pressing.current = true;
        }}
        onFocus={focus}
        onBlur={() => {
          pressing.current = false;
          setOpen(false);
        }}
        aria-label={label}
        render={<Badge size="xs" data-slot="reputation" />}
      >
        <span aria-hidden className="tabular-nums">
          {format.number(score)}
        </span>
      </PopoverTrigger>
      <PopoverContent side="top" align="center" size="sm" initialFocus={false} finalFocus={false}>
        <ReputationDetails score={score} ke={ke} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * What the reputation badge's panel says: "Reputation 72", then "Reading KE…" while it loads, or
 * "KE 1.34" (two decimals, the reader's format) with its one-line meaning; nothing more when the read
 * failed or the ratio is undefined. Exported for /dev/ui, which shows each state.
 */
export function ReputationDetails({ score, ke }: { score: number; ke: KeState }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-0.5 text-xs" data-slot="reputation-details">
      <p className="font-medium">{t("reputationLabel", { score })}</p>
      {ke.status === "loading" ? (
        <p role="status" className="text-muted-foreground">
          {t("keLoading")}
        </p>
      ) : ke.status === "done" && ke.ke !== null ? (
        <>
          <p className="font-medium tabular-nums">{t("keLabel", { ke: format.number(ke.ke, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}</p>
          <p className="text-muted-foreground">{t("keHint")}</p>
        </>
      ) : null}
    </div>
  );
}
