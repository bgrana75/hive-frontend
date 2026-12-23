"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { embedName, embedPlayerUrl, type EmbedProvider, type FrameProvider } from "@/domain/content/embed";

import { FRAME_CONTROLS, FRAME_PLAY_ATTEMPTS } from "./frame-control";
import { VideoPlayer } from "./video-player";
import { watchPlayback } from "./video-playback";

export type EmbedPlayerProps = {
  /** The facade's provider and id (`data-embed`, `data-embed-id`, or a card's `PostVideo`). */
  provider: EmbedProvider;
  id: string;
  /** Keep the facade's 16:9 box while playing (feed cards: nothing below moves); else a video file takes its own shape. */
  fixedRatio?: boolean;
};

/**
 * The player that replaces a video facade once the reader pressed it: the one place a facade
 * becomes a player, for a post's body (RenderedBody) and a feed card (CardVideo). The player URL
 * is rebuilt here from provider and id (`embedPlayerUrl`), never taken from the page. Video files
 * play in VideoPlayer, YouTube and 3Speak in FramePlayer. Starts playing at once: the press asked for it.
 */
export function EmbedPlayer({ provider, id, fixedRatio = false }: EmbedPlayerProps) {
  const src = embedPlayerUrl(provider, id);
  if (src === null) return null;
  const name = embedName(provider, id);
  if (provider === "video") return <VideoPlayer src={src} name={name} autoPlay fixedRatio={fixedRatio} />;
  return <FramePlayer provider={provider} src={src} name={name} />;
}

type FramePlayerProps = { provider: FrameProvider; src: string; name: string };

/**
 * A YouTube or 3Speak player in its sandboxed iframe, in the facade's 16:9 box. Under the page's
 * playback rules (`watchPlayback`): it pauses when another player starts or when scrolled away,
 * by the player's own `postMessage` commands (FRAME_CONTROLS), and starts 3Speak's player, which
 * ignores `autoplay`, with a `play` command once it is ready, so one press plays it.
 */
function FramePlayer({ provider, src, name }: FramePlayerProps) {
  const t = useTranslations("Content");
  const ref = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    const control = FRAME_CONTROLS[provider];
    const send = (message: unknown) => iframe.contentWindow?.postMessage(message, control.origin);
    const playback = watchPlayback({ element: iframe, pause: () => send(control.pause) });
    let playing = false;
    let attempts = 0;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== control.origin || event.source !== iframe.contentWindow) return;
      const state = control.stateOf(event.data);
      if (state === "playing") {
        if (!playing) playback.started();
        playing = true;
      } else if (state === "paused") {
        playing = false;
        // Paused before it ever played (e.g. scrolled away while loading): it waits for the reader.
        attempts = FRAME_PLAY_ATTEMPTS;
      } else if (state === "ready" && !playing && control.play !== null && attempts < FRAME_PLAY_ATTEMPTS) {
        attempts += 1;
        send(control.play);
      }
    };
    const onLoad = () => {
      if (control.hello !== null) send(control.hello);
    };
    window.addEventListener("message", onMessage);
    iframe.addEventListener("load", onLoad);
    // The press that loaded this player is a start: the others pause now.
    playback.started();
    iframe.focus();
    return () => {
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", onLoad);
      playback.stop();
    };
  }, [provider]);

  return (
    <div className="hc-embed-frame">
      <iframe
        ref={ref}
        src={src}
        title={t("videoPlayer", { provider: name })}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
      />
    </div>
  );
}
