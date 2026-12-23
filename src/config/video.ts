/**
 * Hosts whose video files we play in place with the browser's own player (`<video>`), and the
 * name shown on the play button. Adding a host is a one-line change here. Only these hosts become
 * players; a video anywhere else stays a link (src/domain/media/video.ts decides).
 *
 * Each host was checked (2026-12-23): it answers a ranged GET with `206`, `content-type: video/*`
 * and `accept-ranges: bytes`, so seeking works and nothing is downloaded before the reader asks.
 * The IPFS gateways also serve images under the same `/ipfs/<CID>` paths, so a bare gateway link
 * is not taken as a video; only an `<iframe>` / `<video>` pointing there, or a video file name, is.
 */
export const VIDEO_HOSTS: readonly { host: string; name: string }[] = [
  // Skatehive's IPFS gateway: Skatehive (and mycommunity) snaps embed `<iframe src=".../ipfs/<CID>">`.
  { host: "ipfs.skatehive.app", name: "Skatehive" },
  // PeakD's IPFS gateway: PeakD writes `<video src=".../ipfs/<CID>" controls>`.
  { host: "ipfs.hivetasks.com", name: "PeakD" },
  // Liketu Clips: `[Watch clip](https://media.liketu.social/…/play_480p.mp4)`.
  { host: "media.liketu.social", name: "Liketu" },
];
