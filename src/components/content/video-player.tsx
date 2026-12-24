"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { EXTERNAL_REL } from "@/domain/content/embed";
import { proxiedImageUrl, sizedImageUrl } from "@/domain/media/media";

import { watchVideo } from "./video-playback";

const DEFAULT_RATIO = 16 / 9;
/** A tall phone video is letterboxed below this height, so it never fills more than most of a screen. */
const VIDEO_MAX_HEIGHT = "min(70svh, 40rem)";
/** The fallback picture's width from the proxy (the widest content column). */
const PICTURE_WIDTH = 724;

export type VideoPlayerProps = {
  /** The video file, already checked against the allow-list (`videoSourceOf`). */
  src: string;
  /** The host's name ("Skatehive"), for the accessible name and the fallback link. */
  name: string;
  /** Start playing at once: the reader just pressed play on the facade. */
  autoPlay?: boolean;
  /** Stay 16:9 whatever the file's shape (feed cards: nothing below moves; a tall video is letterboxed). */
  fixedRatio?: boolean;
};

/**
 * A video file played by the browser's own player: controls, inline on phones, nothing fetched
 * until it plays (`preload="none"`), one at a time on the page and paused when scrolled away
 * (`watchVideo`). Starts as the facade's 16:9 box, then takes the file's shape once known (after
 * the press), capped at 70% of the screen's height: a tall phone video is letterboxed, so a card
 * never grows past one screen (`fixedRatio`: stays 16:9, for feed cards). A file that cannot be played is tried as a picture (through the
 * image proxy, as every content image), then becomes a link to it.
 */
export function VideoPlayer({ src, name, autoPlay = false, fixedRatio = false }: VideoPlayerProps) {
  const t = useTranslations("Content");
  const ref = useRef<HTMLVideoElement>(null);
  // A file that will not play may be a picture (IPFS gateways serve both by CID): show it through
  // the image proxy, and if that fails too, link to the file.
  const [stage, setStage] = useState<"video" | "image" | "link">("video");
  // 16:9 until the file says otherwise; then its own shape, never taller than VIDEO_MAX_HEIGHT.
  const [ratio, setRatio] = useState(DEFAULT_RATIO);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const stop = watchVideo(video);
    if (autoPlay) {
      video.focus();
      // Refused without a recent press (some browsers): the controls are there to start it.
      void video.play()?.catch(() => undefined);
    }
    return () => {
      // Hidden with its page (React Activity keeps it while another page shows): never play unseen.
      video.pause();
      stop();
    };
  }, [autoPlay, stage]);

  const proxied = proxiedImageUrl(src);
  const picture = proxied === null ? null : sizedImageUrl(proxied, PICTURE_WIDTH);
  return (
    <div className="relative w-full overflow-hidden rounded-lg bg-muted" style={{ aspectRatio: ratio, maxHeight: VIDEO_MAX_HEIGHT }}>
      {stage === "link" || (stage === "image" && picture === null) ? (
        <p role="status" className="absolute inset-0 m-0 flex flex-wrap items-center justify-center gap-x-1 p-4 text-center text-sm text-muted-foreground">
          {t("videoFailed")}{" "}
          <a href={src} rel={EXTERNAL_REL} target="_blank" className="font-medium text-primary underline underline-offset-2">
            {t("openVideo", { provider: name })}
          </a>
        </p>
      ) : stage === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element -- already sized by the Hive image proxy; next/image needs a known size
        <img src={picture ?? ""} alt="" className="absolute inset-0 size-full object-contain" onError={() => setStage("link")} />
      ) : (
        <video
          ref={ref}
          src={src}
          controls
          playsInline
          preload="none"
          aria-label={t("videoPlayer", { provider: name })}
          className="absolute inset-0 size-full object-contain"
          onLoadedMetadata={(event) => {
            const { videoWidth, videoHeight } = event.currentTarget;
            if (!fixedRatio && videoWidth > 0 && videoHeight > 0) setRatio(videoWidth / videoHeight);
          }}
          onError={() => setStage("image")}
        />
      )}
    </div>
  );
}
