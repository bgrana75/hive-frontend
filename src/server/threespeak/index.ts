import "server-only";

/**
 * The 3Speak gateway's entry point. The upload side (embed service: tokens, the bridge, the
 * thumbnail, an asset's status; the only reader of THREESPEAK_API_KEY) is `upload.ts`.
 */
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
