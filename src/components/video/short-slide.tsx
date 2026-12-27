"use client";

import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FeedFramePlayer } from "@/components/content/embed-player";
import { PostActions } from "@/components/post/post-actions";
import { ImpressionMarker } from "@/components/reading/impression-marker";
import { WatchTracker } from "@/components/reading/reading-tracker";
import { SnapActions } from "@/components/snap/snap-actions";
import { Button } from "@/components/ui/button";
import { ChevronDownIcon, ChevronUpIcon, SoundOffIcon, SoundOnIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import type { ShortVideo } from "@/domain/video/short";

export type ShortSlideProps = {
  short: ShortVideo;
  /** ISO "now" the page was ranked at: the reference for the time label. */
  reference: string;
  /** On screen: its player plays. */
  active: boolean;
  /** Its player is mounted (on screen, or next in line); otherwise the still. */
  mounted: boolean;
  /** The feed's sound switch. */
  muted: boolean;
  onToggleSound: () => void;
  /** Move to the previous / next short (desktop buttons); null at either end. */
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
  /** The first slides' stills load at once. */
  eager?: boolean;
};

/**
 * One short, a screen tall (ShortsFeed): the 3Speak player in a 9:16 stage (FeedFramePlayer while
 * mounted, the still otherwise, so nothing loads from 3Speak for shorts far away), the sound switch
 * on the stage, and beside it on wide screens, under it on phones: the author (shared user
 * components), the age, the caption (linking to the short's page, which has its comments) and the
 * shared action row of its kind (SnapActions for a snap, PostActions for a root post, which can be
 * reblogged). Reports one impression when on screen (ImpressionMarker) and its watch time
 * (WatchTracker), for a logged-in reader.
 */
export function ShortSlide({ short, reference, active, mounted, muted, onToggleSound, onPrevious, onNext, eager = false }: ShortSlideProps) {
  const t = useTranslations("Videos.shorts");
  const [playing, setPlaying] = useState(false);
  const titleId = `short-${short.id}`;

  return (
    <article aria-labelledby={titleId} data-slot="short-slide" data-active={active || undefined} className="hc-short">
      <ImpressionMarker author={short.author.name} permlink={short.permlink} />
      <div className="hc-short-frame">
        <div className="hc-short-stage">
          {short.stillUrl ? (
            <Image src={short.stillUrl} alt="" fill sizes="(max-width: 768px) 100vw, 480px" loading={eager ? "eager" : "lazy"} className="object-contain" />
          ) : null}
          {mounted ? (
            <>
              <FeedFramePlayer provider="3speak" id={short.video.id} active={active} muted={muted} onPlayingChange={setPlaying} />
              <WatchTracker author={short.author.name} permlink={short.permlink} playing={active && playing} />
            </>
          ) : null}
          <span className="absolute top-2 right-2 z-10 flex">
            <Button variant="secondary" size="icon" label={muted ? t("soundOn") : t("soundOff")} aria-pressed={!muted} onClick={onToggleSound}>
              {muted ? <SoundOffIcon /> : <SoundOnIcon />}
            </Button>
          </span>
        </div>
      </div>
      <div className="hc-short-info">
        <div className="flex flex-col items-start gap-2 max-md:hidden">
          <Button variant="secondary" size="icon" label={t("previous")} disabled={onPrevious === null} onClick={onPrevious ?? undefined}>
            <ChevronUpIcon />
          </Button>
          <Button variant="secondary" size="icon" label={t("next")} disabled={onNext === null} onClick={onNext ?? undefined}>
            <ChevronDownIcon />
          </Button>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 items-center gap-2.5 text-sm text-muted-foreground">
            <UserAvatar user={short.author} size="md" decorative />
            <span id={titleId} className="flex min-w-0 flex-wrap items-center gap-x-1.5">
              <UserLink user={short.author} variant="strong" />
              <Link href={short.url} className="focus-ring rounded-sm hover:text-foreground hover:underline">
                <RelativeTime date={short.createdAt} reference={reference} />
              </Link>
            </span>
          </div>
          {short.caption ? (
            <p className="line-clamp-3 text-sm leading-relaxed [overflow-wrap:anywhere] md:line-clamp-6">
              <Link href={short.url} className="focus-ring rounded-sm hover:underline">
                {short.caption}
              </Link>
            </p>
          ) : null}
          {short.kind === "post" ? <PostActions post={short} /> : <SnapActions snap={short} quiet={false} />}
        </div>
      </div>
    </article>
  );
}
