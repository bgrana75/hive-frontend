"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type RefObject } from "react";

import { embedName, embedPlayerUrl, type EmbedProvider, type FrameProvider } from "@/domain/content/embed";

import { FRAME_CONTROLS, FRAME_PLAY_ATTEMPTS, type FrameState } from "./frame-control";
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
 * A vertical feed's players (Shorts) are FeedFramePlayer, below.
 */
export function EmbedPlayer({ provider, id, fixedRatio = false }: EmbedPlayerProps) {
  const src = embedPlayerUrl(provider, id);
  if (src === null) return null;
  const name = embedName(provider, id);
  if (provider === "video") return <VideoPlayer src={src} name={name} autoPlay fixedRatio={fixedRatio} />;
  return <FramePlayer provider={provider} src={src} name={name} />;
}

/**
 * Listens to one iframe player's messages (only from its origin and its window, FRAME_CONTROLS) and
 * gives a way to send it commands. Calls `onState` for each state the player reports.
 */
function useFrameMessages(
  ref: RefObject<HTMLIFrameElement | null>,
  provider: FrameProvider,
  onState: (state: FrameState, send: (message: unknown) => void) => void,
) {
  const handler = useRef(onState);
  useEffect(() => {
    handler.current = onState;
  });
  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    const control = FRAME_CONTROLS[provider];
    const send = (message: unknown) => iframe.contentWindow?.postMessage(message, control.origin);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== control.origin || event.source !== iframe.contentWindow) return;
      const state = control.stateOf(event.data);
      if (state !== null) handler.current(state, send);
    };
    const onLoad = () => {
      if (control.hello !== null) send(control.hello);
    };
    window.addEventListener("message", onMessage);
    iframe.addEventListener("load", onLoad);
    return () => {
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", onLoad);
    };
  }, [ref, provider]);
}

/** Sends one command to an iframe player now (a no-op before it has loaded). */
function sendTo(iframe: HTMLIFrameElement | null, provider: FrameProvider, message: unknown) {
  if (message !== null) iframe?.contentWindow?.postMessage(message, FRAME_CONTROLS[provider].origin);
}

type FramePlayerProps = { provider: FrameProvider; src: string; name: string };

/**
 * A YouTube or 3Speak player in its sandboxed iframe, in the facade's 16:9 box. Under the page's
 * playback rules (`watchPlayback`): it pauses when another player starts or when scrolled away,
 * by the player's own `postMessage` commands (FRAME_CONTROLS), and starts 3Speak's player, which
 * ignores `autoplay`, with a `play` command once it is ready, so one press plays it.
 */
function FramePlayer({ provider, src, name }: FramePlayerProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  const playing = useRef(false);
  const attempts = useRef(0);
  const playback = useRef<ReturnType<typeof watchPlayback> | null>(null);

  useFrameMessages(ref, provider, (state, send) => {
    const control = FRAME_CONTROLS[provider];
    if (state === "playing") {
      if (!playing.current) playback.current?.started();
      playing.current = true;
    } else if (state === "paused") {
      playing.current = false;
      // Paused before it ever played (e.g. scrolled away while loading): it waits for the reader.
      attempts.current = FRAME_PLAY_ATTEMPTS;
    } else if (state === "ready" && !playing.current && control.play !== null && attempts.current < FRAME_PLAY_ATTEMPTS) {
      attempts.current += 1;
      send(control.play);
    }
  });

  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    const watched = watchPlayback({ element: iframe, pause: () => sendTo(iframe, provider, FRAME_CONTROLS[provider].pause) });
    playback.current = watched;
    // The press that loaded this player is a start: the others pause now.
    watched.started();
    iframe.focus();
    return () => {
      // Unmounted, or hidden with its page (React Activity keeps the frame while another page shows):
      // a hidden player must not go on playing.
      sendTo(iframe, provider, FRAME_CONTROLS[provider].pause);
      watched.stop();
      playback.current = null;
    };
  }, [provider]);

  return (
    <div className="hc-embed-frame">
      <PlayerFrame ref={ref} src={src} name={name} />
    </div>
  );
}

export type FeedFramePlayerProps = {
  /** The video (a short's `PostVideo`): an iframe provider. */
  provider: FrameProvider;
  id: string;
  /** The one on screen: it plays; any other is paused (and never started). */
  active: boolean;
  /** The feed's sound switch, the same for every player in it. */
  muted: boolean;
  /** What the player reports, for the feed's watch time: true while it plays. */
  onPlayingChange?: (playing: boolean) => void;
};

/**
 * A player in a vertical feed (Shorts): muted, looping and filling its box (`embedPlayerUrl`'s
 * `feed` start). It is mounted while it is on screen or next in line; it plays only while `active`,
 * pauses as soon as it is not (and under the page's rules, `watchPlayback`: another player starting,
 * scrolled mostly away), and follows `muted` by `mute` / `unmute` messages. The one on screen when it
 * mounts starts by itself (muted autoplay, which 3Speak's player does on load); one mounted ahead
 * loads paused and starts with a `play` message when it becomes active. Its URL is fixed at mount,
 * so a change of `active` never reloads the frame.
 */
export function FeedFramePlayer({ provider, id, active, muted, onPlayingChange }: FeedFramePlayerProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [src] = useState(() => embedPlayerUrl(provider, id, { mode: "feed", autoplay: active }));
  const state = useRef({ ready: false, playing: false, attempts: 0 });
  const wanted = useRef({ active, muted });
  const playback = useRef<ReturnType<typeof watchPlayback> | null>(null);
  const reported = useRef(onPlayingChange);
  useEffect(() => {
    wanted.current = { active, muted };
    reported.current = onPlayingChange;
  });

  const control = FRAME_CONTROLS[provider];

  useFrameMessages(ref, provider, (next, send) => {
    const now = state.current;
    if (next === "ready") {
      now.ready = true;
      if (!wanted.current.muted) send(control.unmute);
      if (wanted.current.active && !now.playing && control.play !== null && now.attempts < FRAME_PLAY_ATTEMPTS) {
        now.attempts += 1;
        send(control.play);
      }
    } else if (next === "playing") {
      now.ready = true;
      if (!wanted.current.active) {
        // Started by itself while not on screen: never two playing.
        send(control.pause);
        return;
      }
      if (!now.playing) playback.current?.started();
      now.playing = true;
      reported.current?.(true);
    } else {
      now.playing = false;
      reported.current?.(false);
    }
  });

  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    const watched = watchPlayback({ element: iframe, pause: () => sendTo(iframe, provider, FRAME_CONTROLS[provider].pause) });
    playback.current = watched;
    return () => {
      watched.stop();
      playback.current = null;
    };
  }, [provider]);

  useEffect(() => {
    const now = state.current;
    if (active) {
      now.attempts = 0;
      playback.current?.started();
      // Always asked (play on a playing player does nothing): after the page was hidden and shown
      // again (React Activity, going back), its pause may have come while nobody listened.
      if (now.ready) sendTo(ref.current, provider, FRAME_CONTROLS[provider].play);
    } else if (now.ready) {
      // Before it is ready the frame holds no player yet (it starts paused: the URL asks for no autoplay).
      sendTo(ref.current, provider, FRAME_CONTROLS[provider].pause);
    }
    // Hidden with its page (React Activity keeps the frame while another page shows): pause it.
    const iframe = ref.current;
    return () => {
      if (active) sendTo(iframe, provider, FRAME_CONTROLS[provider].pause);
    };
  }, [active, provider]);

  useEffect(() => {
    if (state.current.ready) sendTo(ref.current, provider, muted ? FRAME_CONTROLS[provider].mute : FRAME_CONTROLS[provider].unmute);
  }, [muted, provider]);

  if (src === null) return null;
  return <PlayerFrame ref={ref} src={src} name={embedName(provider, id)} className="absolute inset-0 size-full border-0" />;
}

/** The one iframe element of every frame player: its permissions, sandbox, referrer policy and accessible title (`name`: the provider's). */
function PlayerFrame({ ref, src, name, className }: { ref: RefObject<HTMLIFrameElement | null>; src: string; name: string; className?: string }) {
  const t = useTranslations("Content");
  return (
    <iframe
      ref={ref}
      src={src}
      title={t("videoPlayer", { provider: name })}
      className={className}
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
    />
  );
}
