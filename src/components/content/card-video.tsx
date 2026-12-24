"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useState, type MouseEvent } from "react";

import { EXTERNAL_REL } from "@/domain/content/embed";
import type { PostVideo } from "@/domain/post/post";

import { EmbedPlayer } from "./embed-player";

export type CardVideoProps = {
  video: PostVideo;
  /** The proxied still (the DTO's `thumbnailUrl`), or null: then the muted panel alone. */
  still: string | null;
  /** The `sizes` hint for the still's srcset. Defaults to the feed column. */
  sizes?: string;
  /** Load the still at once: only for a card likely above the fold. */
  eager?: boolean;
};

/**
 * A feed card's video (PostCard): the same click-to-load facade as in a post's body (`.hc-embed`:
 * the still, the play mark, the source's name), and on a press the shared EmbedPlayer in the same
 * 16:9 box, so nothing below moves. Nothing loads from the video's site before the press. The still
 * is shown whole and never enlarged (`.hc-embed-thumb-whole`). The facade is a link to the video's page,
 * so a modified click or a reader without JavaScript still gets there; the rest of the card is
 * untouched (its title opens the post).
 */
export function CardVideo({ video, still, sizes = "(max-width: 640px) 100vw, 724px", eager = false }: CardVideoProps) {
  const t = useTranslations("Content");
  const [playing, setPlaying] = useState(false);

  if (playing) return <EmbedPlayer provider={video.provider} id={video.id} fixedRatio />;

  const play = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setPlaying(true);
  };

  return (
    <a
      href={video.url}
      rel={EXTERNAL_REL}
      target="_blank"
      className="hc-embed focus-ring"
      data-slot="card-video"
      aria-label={t("playVideo", { provider: video.name })}
      onClick={play}
    >
      {still ? (
        <Image src={still} alt="" fill sizes={sizes} loading={eager ? "eager" : "lazy"} className="hc-embed-thumb hc-embed-thumb-whole" />
      ) : null}
      <span className="hc-embed-play" aria-hidden="true" />
      <span className="hc-embed-label" aria-hidden="true">
        {video.name}
      </span>
    </a>
  );
}
