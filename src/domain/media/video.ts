import { VIDEO_HOSTS } from "@/config/video";

/**
 * Video files we play with the browser's own player: the one rule for which URLs those are. Pure;
 * the content renderer (server) uses it to turn a link or an embed into a click-to-load player,
 * and the browser checks the URL again before loading it.
 *
 * Unlike images, videos cannot go through the Hive image proxy: they load from the host itself,
 * which then sees the reader's address. That is why only allow-listed hosts (src/config/video.ts)
 * qualify, and why nothing is fetched before the reader presses play.
 */

export interface VideoSource {
  /** The https URL to play. */
  url: string;
  /** The host's display name ("Skatehive"); a brand, not translated. */
  name: string;
}

const MAX_VIDEO_URL_LENGTH = 1_000;
/** File names that are videos the browser can usually play. */
const VIDEO_FILE = /\.(?:mp4|m4v|webm|mov)$/i;

/**
 * The video at `href`, or null. `embedded` is true when the author wrote it as an `<iframe>` or
 * `<video>`: then any path on an allow-listed host is a video (the gateway serves the file). A
 * plain link must also name a video file, because the same gateways serve images by CID.
 */
export function videoSourceOf(href: string, { embedded }: { embedded: boolean }): VideoSource | null {
  const trimmed = href.trim().replace(/^\/\//, "https://");
  if (trimmed === "" || trimmed.length > MAX_VIDEO_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
  const entry = VIDEO_HOSTS.find(({ host }) => host === url.hostname.toLowerCase());
  if (!entry) return null;
  if (!embedded && !VIDEO_FILE.test(url.pathname)) return null;
  if (url.pathname === "/" || url.pathname === "") return null;
  return { url: url.href, name: entry.name };
}
