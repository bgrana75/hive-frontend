import "server-only";

/**
 * The 3Speak gateway's entry point: the public read API (`client.ts`: feeds and shorts, no key) and
 * the upload side (`upload.ts`: the embed service's tokens, the bridge, the thumbnail and an asset's
 * status; the only reader of THREESPEAK_API_KEY). Each has its own error class.
 */
export {
  THREESPEAK_MAX_LIMIT,
  ThreeSpeakError,
  threeSpeak,
  type ThreeSpeakClient,
  type ThreeSpeakErrorKind,
  type ThreeSpeakShort,
  type ThreeSpeakShortsPage,
} from "./client";
export {
  isThreeSpeakConfigured,
  linkVideoToHive,
  mintUploadToken,
  pickUploadHost,
  readVideo,
  setVideoThumbnail,
  THREESPEAK_TIMEOUT_MS,
  ThreeSpeakUploadError,
  type HiveLink,
  type ThreeSpeakUploadErrorKind,
  type ThreeSpeakVideo,
  type UploadToken,
  type UploadTokenRequest,
} from "./upload";
