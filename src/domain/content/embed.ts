import { isAccountName, isPermlink } from "./hive-identifiers";

/**
 * Video embeds in Hive content: the deliberate set we play in place, and how. Pure; the content
 * renderer (server) turns a link into a click-to-load facade with `embedOf`, and the browser builds
 * the player URL with `embedPlayerUrl` only after the reader clicks, so no third party is contacted
 * on page view. Everything else (Vimeo, Odysee, X, Instagram, Spotify …) stays a plain link.
 */

export const EMBED_PROVIDERS = ["youtube", "3speak"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

export const isEmbedProvider = (value: unknown): value is EmbedProvider =>
  typeof value === "string" && (EMBED_PROVIDERS as readonly string[]).includes(value);

/** The provider names as shown on a facade. Brand names: not translated. */
export const EMBED_PROVIDER_NAMES: Readonly<Record<EmbedProvider, string>> = {
  youtube: "YouTube",
  "3speak": "3Speak",
};

export interface Embed {
  provider: EmbedProvider;
  /** YouTube: the 11-character video id, with `?start=` seconds when the link had one. 3Speak: `author/permlink`. */
  id: string;
  /** Where the video lives, for the link the facade is (and for readers without JavaScript). */
  url: string;
  /** A still to show on the facade, at its source (the renderer proxies it), or null. */
  thumbnail: string | null;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"]);
const THREESPEAK_HOSTS = new Set(["3speak.tv", "play.3speak.tv", "3speak.online", "3speak.co"]);
/** An embed id as the browser receives it in `data-embed-id`; checked again before building a player URL. */
const YOUTUBE_EMBED_ID = /^([A-Za-z0-9_-]{11})(?:\?start=(\d{1,6}))?$/;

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

/** The embed a URL points to, or null when it is not one we play in place. */
export function embedOf(href: string): Embed | null {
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
    };
  }

  if (THREESPEAK_HOSTS.has(hostOf(url)) && ["/watch", "/embed"].includes(url.pathname)) {
    const [author, permlink, ...rest] = (url.searchParams.get("v") ?? "").split("/");
    if (rest.length > 0 || !author || !permlink || !isAccountName(author) || !isPermlink(permlink)) return null;
    return {
      provider: "3speak",
      id: `${author}/${permlink}`,
      url: `https://3speak.tv/watch?v=${author}/${permlink}`,
      thumbnail: null,
    };
  }
  return null;
}

/**
 * The player URL for an embed id from the page (`data-embed-id`), or null when the id is not
 * well-formed: the id is page content, so it is validated here, not trusted. YouTube plays from
 * youtube-nocookie.com; 3Speak from its embed page (the URL Hive's own content renderer uses).
 */
export function embedPlayerUrl(provider: string, id: string): string | null {
  if (provider === "youtube") {
    const match = YOUTUBE_EMBED_ID.exec(id);
    if (!match) return null;
    const start = match[2] ? `&start=${match[2]}` : "";
    return `https://www.youtube-nocookie.com/embed/${match[1]}?autoplay=1${start}`;
  }
  if (provider === "3speak") {
    const [author, permlink, ...rest] = id.split("/");
    if (rest.length > 0 || !author || !permlink || !isAccountName(author) || !isPermlink(permlink)) return null;
    return `https://3speak.tv/embed?v=${author}/${permlink}&autoplay=true`;
  }
  return null;
}
