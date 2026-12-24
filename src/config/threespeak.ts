/**
 * 3Speak settings: public, safe on server and client. The Videos section (reading and playing) and
 * video uploads (docs/AUTH.md §9 "Video uploads") both read them from here, so a host or the app
 * name is a one-line change. The API key is not here: only the 3Speak gateway reads it
 * (src/config/threespeak-key.ts); the switch is `VIDEO_UPLOAD_ENABLED` in src/config/env.ts.
 */

/** The `frontend_app` our uploads carry at 3Speak (owner decision 2026-12-24): their app filter and listing key off it. */
export const THREESPEAK_APP = "hivebr";

/** 3Speak's player: every embed URL is `${THREESPEAK_EMBED_BASE}?v=<owner>/<asset permlink>`. */
export const THREESPEAK_EMBED_BASE = "https://play.3speak.tv/embed";

/** The ONE place an embed URL is written: the player for `owner`'s asset `asset` (the asset permlink, not the Hive post's). */
export const threeSpeakEmbedUrl = (owner: string, asset: string) => `${THREESPEAK_EMBED_BASE}?v=${owner}/${asset}`;

/** An asset permlink as 3Speak mints them (`oinu4gef`): lower-case letters, digits and hyphens. */
export const THREESPEAK_ASSET_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/;

/**
 * Upload hosts, preferred first (checked 2026-12-24: both answer `/health` with `acceptingUploads`
 * and free disk). The legacy `embed.3speak.tv` is left out on purpose: slow, and its resume is
 * broken (the guide, §3). All hosts share one database, so any of them answers `/video/*` for an
 * asset; the chunked upload's session lives on the one host that opened it.
 */
export const THREESPEAK_UPLOAD_HOSTS = ["https://embed2.3speak.tv", "https://embed-okinoko.okinoko.io"] as const;

/** A host reporting less free disk than this is skipped (as 3Speak's own client does). */
export const THREESPEAK_MIN_FREE_DISK_PCT = 3;

/**
 * The reward split every post carrying a 3Speak upload must declare (the guide, §7: mandatory, not
 * configurable; owner approval 2026-12-24 for exactly these two, always, no Pro exemption). Sorted by
 * account name, as the chain demands. Weights are hundredths of a percent: 1 % and 10 %.
 */
export const THREESPEAK_BENEFICIARIES = [
  { account: "encoder.pay", weight: 100 },
  { account: "threespeakfund", weight: 1000 },
] as const;

/** Upload limits per mode. */
export const VIDEO_UPLOAD_LIMITS = {
  short: {
    /** The largest file accepted for a Short (a 2-minute phone clip is far smaller). */
    maxBytes: 500 * 1024 * 1024,
    /** 3Speak's Shorts limit (`SHORTS_MAX_DURATION_SEC`): every encoder handles 2 minutes. */
    maxSeconds: 120,
  },
  long: {
    /** 3Speak's default (and cap) for a token: 1 GiB. */
    maxBytes: 1024 * 1024 * 1024,
    maxSeconds: null,
  },
} as const;

/** How long an upload token lives (seconds; 3Speak's cap is 1800). It is consumed when the upload opens. */
export const VIDEO_UPLOAD_TOKEN_TTL_SECONDS = 1800;
