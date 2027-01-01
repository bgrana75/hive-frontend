import { z } from "zod";

/**
 * Runs in the browser before the app's own modules (Next.js `instrumentation-client`). zod is told
 * to validate without compiling code: by default every object schema probes `new Function` when it
 * is defined (zod's faster "JIT" path), which the Content-Security-Policy refuses (no
 * `'unsafe-eval'`) and would report on every page (docs/SECURITY.md). The server keeps the default.
 */
z.config({ jitless: true });
