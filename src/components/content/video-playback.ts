/**
 * The page's rules for every video player we show (VideoPlayer's `<video>`, YouTube's and 3Speak's
 * iframes in FramePlayer): at most one plays at a time (one starting pauses the others), and one
 * that scrolls mostly out of view pauses. Browser only; a plain module so every player on the page,
 * in a post's body or on a feed card, shares one registry.
 */

/** A playing video pauses once less than this share of it is on screen. */
export const VISIBLE_SHARE_TO_KEEP_PLAYING = 0.25;

/** A player under the page's rules: the element on screen, and how to pause it (harmless when paused). */
export interface Playback {
  element: Element;
  pause: () => void;
}

const players = new Set<Playback>();

/**
 * Follows `player` under the page's rules. Call `started()` when it starts playing (the others
 * pause); `stop()` when it goes away.
 */
export function watchPlayback(player: Playback): { started: () => void; stop: () => void } {
  const observer =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(
          (entries) => {
            const entry = entries.at(-1);
            if (entry && entry.intersectionRatio < VISIBLE_SHARE_TO_KEEP_PLAYING) player.pause();
          },
          { threshold: [0, VISIBLE_SHARE_TO_KEEP_PLAYING] },
        );
  observer?.observe(player.element);
  players.add(player);
  return {
    started: () => {
      for (const other of players) if (other !== player) other.pause();
    },
    stop: () => {
      observer?.disconnect();
      players.delete(player);
    },
  };
}

/** Follows a `<video>` under the page's rules until the returned function is called. */
export function watchVideo(video: HTMLVideoElement): () => void {
  const { started, stop } = watchPlayback({
    element: video,
    pause: () => {
      if (!video.paused) video.pause();
    },
  });
  video.addEventListener("play", started);
  return () => {
    video.removeEventListener("play", started);
    stop();
  };
}
