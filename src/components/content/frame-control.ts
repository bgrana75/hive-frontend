import { THREESPEAK_PLAYER_ORIGIN } from "@/config/threespeak";
import type { FrameProvider } from "@/domain/content/embed";

/**
 * How we talk to a video player in its iframe (YouTube, 3Speak), by `postMessage` only: the page
 * cannot reach into another site's frame. Pure; FramePlayer sends the messages and reads the replies.
 *
 * - 3Speak's player (play.3speak.tv, checked 2026-12-23) ignores `autoplay=1` but takes a `play`
 *   command; it announces itself with `3speak-durationchange` / `3speak-source` (and sometimes
 *   `3speak-player-ready`), and reports `3speak-play` / `3speak-pause` / `3speak-ended`. So one
 *   press on our facade plays it: we load the frame, then send `play` once it is ready.
 * - YouTube's (with `enablejsapi=1`) starts by itself after the press (`autoplay=1`); it reports its
 *   state once we say we are `listening`, and takes `pauseVideo`.
 */

/** What a frame's message says about its player. */
export type FrameState = "ready" | "playing" | "paused";

export interface FrameControl {
  /** The only origin we send to and accept messages from. */
  origin: string;
  /** Sent when the frame has loaded, so the player starts reporting; null when it reports anyway. */
  hello: unknown;
  /** Sent once the player is ready, to start it; null when `autoplay` already does. */
  play: unknown;
  pause: unknown;
  /** Silence and un-silence the player (a vertical feed's sound switch). */
  mute: unknown;
  unmute: unknown;
  stateOf: (data: unknown) => FrameState | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** YouTube's player states: 1 playing, 2 paused, 0 ended. */
function youtubeState(state: unknown): FrameState | null {
  if (state === 1) return "playing";
  if (state === 2 || state === 0) return "paused";
  return null;
}

function parseJson(data: unknown): unknown {
  if (typeof data !== "string") return null;
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return null;
  }
}

const THREESPEAK_STATES: Readonly<Record<string, FrameState>> = {
  "3speak-player-ready": "ready",
  "3speak-durationchange": "ready",
  "3speak-source": "ready",
  "3speak-play": "playing",
  "3speak-pause": "paused",
  "3speak-ended": "paused",
};

export const FRAME_CONTROLS: Readonly<Record<FrameProvider, FrameControl>> = {
  "3speak": {
    origin: THREESPEAK_PLAYER_ORIGIN,
    hello: null,
    play: { type: "play" },
    pause: { type: "pause" },
    mute: { type: "mute" },
    unmute: { type: "unmute" },
    stateOf: (data) => (isRecord(data) && typeof data.type === "string" ? (THREESPEAK_STATES[data.type] ?? null) : null),
  },
  youtube: {
    origin: "https://www.youtube-nocookie.com",
    hello: JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
    play: null,
    pause: JSON.stringify({ event: "command", func: "pauseVideo", args: [] }),
    mute: JSON.stringify({ event: "command", func: "mute", args: [] }),
    unmute: JSON.stringify({ event: "command", func: "unMute", args: [] }),
    stateOf: (data) => {
      const message = parseJson(data);
      if (!isRecord(message)) return null;
      if (message.event === "onStateChange") return youtubeState(message.info);
      if (message.event === "infoDelivery" && isRecord(message.info)) return youtubeState(message.info.playerState);
      if (message.event === "initialDelivery" || message.event === "onReady") return "ready";
      return null;
    },
  },
};

/** How many times FramePlayer sends `play` before leaving it to the player's own button. */
export const FRAME_PLAY_ATTEMPTS = 3;
