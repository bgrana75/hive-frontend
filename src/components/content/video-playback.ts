/**
 * The page's rules for videos played with the browser's own player (VideoPlayer): at most one
 * plays at a time (starting one pauses the others), and a video that scrolls mostly out of view
 * pauses. Browser only; a plain module so every player on the page shares one registry.
 */

/** A playing video pauses once less than this share of it is on screen. */
export const VISIBLE_SHARE_TO_KEEP_PLAYING = 0.25;

const videos = new Set<HTMLVideoElement>();

/** Follows `video` under the page's rules until the returned function is called. */
export function watchVideo(video: HTMLVideoElement): () => void {
  const pauseOthers = () => {
    for (const other of videos) if (other !== video && !other.paused) other.pause();
  };
  video.addEventListener("play", pauseOthers);
  const observer =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(
          (entries) => {
            const entry = entries.at(-1);
            if (entry && entry.intersectionRatio < VISIBLE_SHARE_TO_KEEP_PLAYING && !video.paused) video.pause();
          },
          { threshold: [0, VISIBLE_SHARE_TO_KEEP_PLAYING] },
        );
  observer?.observe(video);
  videos.add(video);
  return () => {
    video.removeEventListener("play", pauseOthers);
    observer?.disconnect();
    videos.delete(video);
  };
}
