/**
 * The origin `next start` gives its own server (`http://<host given with -H, or localhost>:<port>`),
 * which Next.js sets in the process environment at start-up. Read per call: it is only known once
 * the server is listening, never at build time. Undefined under `next dev`'s tests and in jobs.
 */
export function nextServerOrigin(): string | undefined {
  return process.env.__NEXT_PRIVATE_ORIGIN || undefined;
}
