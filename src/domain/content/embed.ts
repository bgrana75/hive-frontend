import { THREESPEAK_HOSTS, THREESPEAK_PLAYER_ORIGIN } from "@/config/threespeak";
import { videoSourceOf } from "@/domain/media/video";

import { isAccountName, isPermlink } from "./hive-identifiers";

/**
 * Video embeds in Hive content: the deliberate set we play in place, and how. Pure; the content
 * renderer (server) turns a link into a click-to-load facade with `embedOf`, and the browser builds
 * the player URL with `embedPlayerUrl` only after the reader clicks, so no third party is contacted
 * on page view. YouTube and 3Speak play in their own iframe; `video` is a file on an allow-listed
 * host (src/config/video.ts: Skatehive, PeakD and Liketu videos) played by the browser's own
 * player (VideoPlayer). Everything else (Vimeo, Odysee, X, Instagram, Spotify …) stays a plain link.
 */

/** `rel` of every link from user content that leaves the site (no endorsement, no opener, no referrer). */
export const EXTERNAL_REL = "nofollow noopener noreferrer ugc";

export const EMBED_PROVIDERS = ["youtube", "3speak", "video"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];
/** The providers that play in their own iframe. */
export type FrameProvider = Exclude<EmbedProvider, "video">;

export const isEmbedProvider = (value: unknown): value is EmbedProvider =>
  typeof value === "string" && (EMBED_PROVIDERS as readonly string[]).includes(value);

/** The iframe providers' names as shown on a facade. Brand names: not translated. */
export const EMBED_PROVIDER_NAMES: Readonly<Record<FrameProvider, string>> = {
  youtube: "YouTube",
  "3speak": "3Speak",
};

export interface Embed {
  provider: EmbedProvider;
  /** YouTube: the 11-character video id, with `?start=` seconds when the link had one. 3Speak: `author/permlink`. Video: the file's URL. */
  id: string;
  /** Where the video lives, for the link the facade is (and for readers without JavaScript). */
  url: string;
  /** A still to show on the facade, at its source (the renderer proxies it), or null. */
  thumbnail: string | null;
  /** The name shown on the facade ("YouTube", "Skatehive"). A brand: not translated. */
  name: string;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"]);
const THREESPEAK_HOST_SET = new Set(THREESPEAK_HOSTS);
/** An embed id as the browser receives it in `data-embed-id`; checked again before building a player URL. */
const YOUTUBE_EMBED_ID = /^([A-Za-z0-9_-]{11})(?:\?start=(\d{1,6}))?$/;

/** Where a pressed YouTube facade plays (no cookies until the reader plays it). */
const YOUTUBE_PLAYER_ORIGIN = "https://www.youtube-nocookie.com";

/**
 * Every origin a player iframe can load from (`embedPlayerUrl`): the Content-Security-Policy's
 * frame-src is exactly this list (src/domain/security). Video files play in `<video>`, not a frame.
 */
export const EMBED_FRAME_ORIGINS: readonly string[] = [YOUTUBE_PLAYER_ORIGIN, THREESPEAK_PLAYER_ORIGIN];

/** 3Speak's player host: embeds and the plain watch page for a video id. */
const threeSpeakWatchUrl = (author: string, id: string) => `${THREESPEAK_PLAYER_ORIGIN}/watch?v=${author}/${id}`;

const hostOf = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, "");

/** Seconds from a YouTube `t` / `start` value: "90", "90s", "1m30s", "1h2m3s". */
function startSeconds(value: string | null): number | null {
  if (!value) return null;
  if (/^\d+s?$/.test(value)) return Number.parseInt(value, 10);
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!match || value === "") return null;
  const [, h = "0", m = "0", s = "0"] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function youtubeIdOf(url: URL): string | null {
  const host = hostOf(url);
  if (host === "youtu.be") return url.pathname.split("/")[1] ?? null;
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (url.pathname === "/watch") return url.searchParams.get("v");
  const [, kind, id] = url.pathname.split("/");
  return ["embed", "shorts", "live", "v"].includes(kind ?? "") ? (id ?? null) : null;
}

/**
 * The embed a URL points to, or null when it is not one we play in place. `embedded`: the author
 * wrote it as an `<iframe>` or `<video>` source (for video files, see `videoSourceOf`).
 */
export function embedOf(href: string, { embedded = false }: { embedded?: boolean } = {}): Embed | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const youtubeId = youtubeIdOf(url);
  if (youtubeId !== null) {
    if (!YOUTUBE_ID.test(youtubeId)) return null;
    const start = startSeconds(url.searchParams.get("t") ?? url.searchParams.get("start"));
    return {
      provider: "youtube",
      id: start ? `${youtubeId}?start=${start}` : youtubeId,
      url: `https://www.youtube.com/watch?v=${youtubeId}${start ? `&t=${start}s` : ""}`,
      thumbnail: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
      name: EMBED_PROVIDER_NAMES.youtube,
    };
  }

  if (THREESPEAK_HOST_SET.has(hostOf(url)) && ["/watch", "/embed"].includes(url.pathname)) {
    const [author, permlink, ...rest] = (url.searchParams.get("v") ?? "").split("/");
    if (rest.length > 0 || !author || !permlink || !isAccountName(author) || !isPermlink(permlink)) return null;
    return {
      provider: "3speak",
      id: `${author}/${permlink}`,
      url: threeSpeakWatchUrl(author, permlink),
      thumbnail: null,
      name: EMBED_PROVIDER_NAMES["3speak"],
    };
  }
  const video = videoSourceOf(href, { embedded });
  return video ? { provider: "video", id: video.url, url: video.url, thumbnail: null, name: video.name } : null;
}

/**
 * Whether a link goes to a video we play in place, or to a page on 3Speak (its app links each video's
 * page, `3speak.tv/shorts?v=…`, under the player). A line that is only such a link says nothing the
 * player does not (`excerptOf`).
 */
export function isVideoLink(href: string): boolean {
  if (embedOf(href) !== null || embedOf(href, { embedded: true }) !== null) return true;
  try {
    return THREESPEAK_HOST_SET.has(hostOf(new URL(href)));
  } catch {
    return false;
  }
}

/** The name of an embed from the page (`data-embed`, `data-embed-id`), for the player's accessible name. */
export function embedName(provider: EmbedProvider, id: string): string {
  return provider === "video" ? (videoSourceOf(id, { embedded: true })?.name ?? "") : EMBED_PROVIDER_NAMES[provider];
}

/**
 * How a player starts. `press` (the default): the reader pressed a facade, so it plays at once with
 * sound. `feed`: one of a vertical feed's players (Shorts): muted, looping, filling its box, and it
 * starts by itself only when `autoplay` (the one on screen when it loads); a neighbour loaded ahead
 * waits for a `play` message. Checked on 3Speak's player 2026-12-24: it reads `mute`, `loop`,
 * `autoplay` and `layout=fill` from its URL and plays muted on load with `autoplay=1&mute=1`
 * (`autoplay=1` alone is skipped in Chrome), and it takes `play`, `pause`, `mute` and `unmute` messages.
 */
export type PlayerStart = { mode: "press" } | { mode: "feed"; autoplay: boolean };

const PRESSED: PlayerStart = { mode: "press" };

/**
 * The player URL for an embed id from the page (`data-embed-id`), or null when the id is not
 * well-formed: the id is page content, so it is validated here, not trusted. YouTube plays from
 * youtube-nocookie.com (`enablejsapi=1`: it takes our pause, FRAME_CONTROLS); 3Speak from its player (`play.3speak.tv/embed`, the host its app writes
 * into posts since 2026; the old `3speak.tv/embed` now serves the site's home page, checked
 * 2026-12-23), which plays new video ids and old `author/permlink` ids alike, with `mode=iframe`
 * (the bare player, no page chrome) and `autoplay=1` (which Chrome skips with sound: FramePlayer sends it a `play`
 * command once ready, so one press plays it); a video file from
 * its allow-listed host. `start` (PlayerStart) is for 3Speak's player; the others always start as pressed.
 */
export function embedPlayerUrl(provider: string, id: string, start: PlayerStart = PRESSED): string | null {
  if (provider === "youtube") {
    const match = YOUTUBE_EMBED_ID.exec(id);
    if (!match) return null;
    const startAt = match[2] ? `&start=${match[2]}` : "";
    return `${YOUTUBE_PLAYER_ORIGIN}/embed/${match[1]}?autoplay=1&enablejsapi=1${startAt}`;
  }
  if (provider === "3speak") {
    const [author, permlink, ...rest] = id.split("/");
    if (rest.length > 0 || !author || !permlink || !isAccountName(author) || !isPermlink(permlink)) return null;
    const base = `${THREESPEAK_PLAYER_ORIGIN}/embed?v=${author}/${permlink}&mode=iframe`;
    if (start.mode === "press") return `${base}&autoplay=1`;
    return `${base}&mute=1&loop=1&layout=fill${start.autoplay ? "&autoplay=1" : ""}`;
  }
  // A video file: played by the browser's own player, only from an allow-listed host.
  if (provider === "video") return videoSourceOf(id, { embedded: true })?.url ?? null;
  return null;
}

/**
 * A PostgreSQL regular expression matching a stored lead video (`content.video_embed`) on 3Speak:
 * any of THREESPEAK_HOSTS, with or without "www.". What the Videos view's "3Speak" filter narrows to.
 */
export function threeSpeakUrlPattern(): string {
  const hosts = THREESPEAK_HOSTS.map((host) => host.replace(/\./g, "\\.")).join("|");
  return `^https?://(www\\.)?(${hosts})/`;
}
