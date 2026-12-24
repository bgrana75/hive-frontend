import { VIDEO_SNIFF_BYTES, type VideoFacts } from "@/domain/media/video-upload";

/**
 * What the browser can learn about a picked video before uploading it, locally (nothing leaves the
 * device): its first bytes (the container, `sniffVideoContainer`), its length and shape from a
 * detached `<video>` element, and a poster frame drawn on a canvas as the thumbnail candidate.
 * Files the browser cannot decode (HEVC on many desktops, some MOV) give no facts and no poster:
 * they still upload (3Speak transcodes them; its encoder makes a thumbnail).
 */

/** How long the browser may take to read the metadata or draw the frame before we go on without. */
const METADATA_TIMEOUT_MS = 8_000;
/** The poster frame: a second in, or a tenth of the way for very short clips. */
const posterTime = (duration: number) => (Number.isFinite(duration) && duration > 0 ? Math.min(1, duration / 10) : 0);
/** The poster's longest side, in pixels (enough for a card; JPEG keeps it small). */
const POSTER_MAX_SIDE = 1280;

export interface VideoProbe {
  head: Uint8Array;
  facts: VideoFacts | null;
  poster: Blob | null;
}

export async function probeVideo(file: File): Promise<VideoProbe> {
  const head = new Uint8Array(await file.slice(0, VIDEO_SNIFF_BYTES).arrayBuffer());
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  try {
    const loaded = await waitFor(video, "loadedmetadata", () => (video.src = url));
    if (!loaded) return { head, facts: null, poster: null };
    const facts: VideoFacts = { durationSeconds: video.duration, width: video.videoWidth, height: video.videoHeight };
    const seeked = await waitFor(video, "seeked", () => (video.currentTime = posterTime(video.duration)));
    return { head, facts, poster: seeked ? await drawPoster(video) : null };
  } catch {
    return { head, facts: null, poster: null };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Runs `start`, then waits for `event` (true), an error or the timeout (false). */
function waitFor(video: HTMLVideoElement, event: "loadedmetadata" | "seeked", start: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), METADATA_TIMEOUT_MS);
    function finish(ok: boolean) {
      clearTimeout(timer);
      video.removeEventListener(event, onEvent);
      video.removeEventListener("error", onError);
      resolve(ok);
    }
    const onEvent = () => finish(true);
    const onError = () => finish(false);
    video.addEventListener(event, onEvent);
    video.addEventListener("error", onError);
    start();
  });
}

function drawPoster(video: HTMLVideoElement): Promise<Blob | null> {
  const { videoWidth: width, videoHeight: height } = video;
  if (width === 0 || height === 0) return Promise.resolve(null);
  const scale = Math.min(1, POSTER_MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(null);
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.85));
}
