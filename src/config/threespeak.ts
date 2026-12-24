/**
 * 3Speak, in one place: its hosts, our app name there and its public read API. Pure constants, safe
 * on the server and in the browser (no secrets: the read API needs none). The read gateway is
 * src/server/threespeak; the player's messages are FRAME_CONTROLS (src/components/content/frame-control.ts);
 * which links are 3Speak videos is `embedOf` (src/domain/content/embed.ts), over the hosts below.
 * Upload settings (the write API, the API key's name) belong here too, beside these.
 *
 * Checked against the live services on 2026-12-24 (docs/RECOMMENDER.md "Shorts").
 */

/** Hosts whose `/watch?v=` and `/embed?v=` links are 3Speak videos (`embedOf`). */
export const THREESPEAK_HOSTS: readonly string[] = ["3speak.tv", "play.3speak.tv", "3speak.online", "3speak.co"];

/**
 * 3Speak's player: what every embed URL points at (`/embed?v=<owner>/<asset permlink>`), and the only
 * origin our pages exchange `postMessage` with.
 */
export const THREESPEAK_PLAYER_ORIGIN = "https://play.3speak.tv";

/** The `frontend_app` name our uploads carry at 3Speak (owner, 2026-12-24); it also filters a feed to our own uploads (`app=`). */
export const THREESPEAK_APP = "hivebr";

/** The public read API (feeds and shorts): GET only, no key, CORS open. Called from our server only, never the browser. */
export const THREESPEAK_READ_URL = "https://checker.3speak.tv";

/**
 * The User-Agent of our server's reads: names the app, nothing about any reader. No request to
 * 3Speak ever carries a user identifier (`currentuser` is never sent: personalisation is ours).
 */
export const THREESPEAK_USER_AGENT = "HiveBR (+https://hivebr.app)";

/** How long one read may take before it counts as unavailable. */
export const THREESPEAK_READ_TIMEOUT_MS = 8_000;
