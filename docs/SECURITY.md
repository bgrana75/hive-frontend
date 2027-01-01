# Security headers: the Content-Security-Policy

What the browser is allowed to load and run on our pages, and why. Rules for keys, sessions and personal data are
in CLAUDE.md §8 and `docs/AUTH.md`.

## 1. Where it lives

- **One builder:** `src/domain/security/content-security-policy.ts` (`contentSecurityPolicy`, `pagePolicy`). Every
  host it names comes from the module that owns it (Hive nodes `src/config/hive-nodes.ts`, the HiveAuth relay
  there too, 3Speak upload hosts `src/config/threespeak.ts`, video hosts `src/config/video.ts`, player iframes
  `src/domain/content/embed.ts`, the image proxy `src/domain/media/media.ts`). Never a copy in the builder.
- **Set by the proxy** (`src/proxy.ts`) on every response it answers, with a fresh 128-bit nonce per request, on the
  response and on the request: Next.js reads the nonce from the request's policy header and puts it on every
  script and style it streams. API routes are outside the proxy and carry no policy (they are not documents).
- **Switch:** `CSP_MODE` in `src/config/env.ts`: `off`, `report-only` (the default: nothing is blocked, violations
  are reported) or `enforce`. **To enforce, set `CSP_MODE=enforce`** and restart. Proposed: after a day of reports
  with no unexplained entry in `/api/health` → `csp.reports`.

## 2. The policy

| Directive | Value | Why |
|---|---|---|
| `default-src` | `'self'` | Everything not named below. |
| `script-src` | `'self'`, `'nonce-…'`, hashes, `'report-sample'` | See §3. Never `'unsafe-inline'`; `'unsafe-eval'` only in development (React's debugging uses it there). |
| `style-src` | `'self'`, `'nonce-…'`, hashes of our own offline page's and sonner's fixed `<style>` texts, `'report-sample'` | Stylesheets are files; Next.js's inline styles carry the nonce. sonner inserts an empty `<style>` and then fills it: both texts are hashed (`LIBRARY_STYLE_HASHES`; a test recomputes sonner's from the installed package). |
| `style-src-attr` | `'unsafe-inline'` | React `style={…}` attributes (sizes, positions, progress bars, avatars' colours). Attributes cannot run code; removing them would mean rewriting many components for little gain. |
| `img-src` | `'self' data: blob:` + the image proxy | Every picture goes through the image proxy; `blob:` for upload previews. |
| `font-src` | `'self'` | `next/font` serves the fonts from our origin. |
| `connect-src` | `'self'`, the public Hive API nodes, the HiveAuth relay (`wss://`), the 3Speak upload hosts | The browser's chain reads and the wallet library's node (Aioha is pointed at `PUBLIC_HIVE_NODES`), HiveAuth login, video uploads. Image uploads go through our server, so the image hoster is not needed. Keychain and Peak Vault are extensions (not bound by the page's policy); Ledger uses WebUSB. |
| `media-src` | `'self' blob:` + the video hosts | Video files played in place (after a press). |
| `frame-src` | the player origins | YouTube (nocookie) and 3Speak, only after a press. |
| `worker-src` / `manifest-src` | `'self'` | The service worker and the manifest. |
| `object-src` | `'none'` | No plugins. |
| `base-uri` | `'self'` | A `<base>` injection cannot redirect relative URLs. |
| `form-action` | `'self'` | Forms post only to us (Server Actions). |
| `frame-ancestors` | `'none'` | No one frames our pages (clickjacking). |
| `report-uri` | `/api/csp-report` | §4. |

## 3. Scripts: nonce, hashes, and why not `'strict-dynamic'`

With Cache Components each page's **static shell is prerendered at build time**, when there is no request and so no
nonce. What is in that shell carries none:

- the chunk files (`<script src="/_next/static/…" async>`): allowed by `'self'` (every script file is ours);
- React's inline scripts: the Suspense reveal runtime (`$RB`/`$RV`), `$RC("B:n","S:n")` per boundary, `$RT`;
- our own fixed inline scripts (theme, post view, install prompt, the not-found page's language, the offline page's):
  `ALL_DOCUMENT_SCRIPTS` in `src/components/shell/document-scripts.ts`, the one list the document renders and the
  policy hashes.

React's shell scripts are allowed **by hash**, read from this build's own shells (`.next/server/app/**/*.html`) once
per process (`src/server/static-shell-scripts.ts`): build output only, never user content. Everything streamed per
request (the rest of the page, the flight data, Next.js's bootstrap) carries the nonce. On 2027-01-01 the header was
2.5 KB with 29 hashes, and building it took 2.6 µs per request.

**Why not `'strict-dynamic'`** (the classic "strict CSP"): with it, browsers ignore `'self'`, so the shell's chunk
`<script src>` tags (no nonce, prerendered) would be refused, and Next.js would fetch them again from its nonced
bootstrap: a violation report per chunk on every page load, about 24 per page. The alternatives:

- **Nonces only, dynamic rendering everywhere** (Next.js docs: "PPR is incompatible with nonce-based CSP"): every
  page rendered per request, no static shell. It would undo the server-load work of December. Rejected.
- **Hashes only (Next.js experimental SRI):** keeps static pages, but still needs the nonce for streamed scripts,
  and is experimental. Not needed now.
- **`'self'` + nonce + shell hashes (chosen):** no third-party script is allowed anywhere; an injected inline
  script or event handler is refused. What `'self'` adds is "any script file on our origin": we serve no
  user-uploaded files (uploads go to the image hoster and 3Speak) and our JSON answers are refused as scripts by
  the browser's MIME check.

zod is told not to probe `new Function` in the browser (`z.config({ jitless: true })` in
`src/instrumentation-client.ts`, which runs before the app's modules), so no `'unsafe-eval'` is needed.

JSON-LD (`<script type="application/ld+json">`) is data, not run, and needs nothing.

## 4. Reports

`POST /api/csp-report` (`src/app/api/csp-report/route.ts`, `src/domain/security/csp-report(.data).ts`):

- Both formats (`application/csp-report`, `application/reports+json`), validated with zod, at most 16 KB and 20
  reports per request. Always 204.
- 30 requests per requester per minute, counted in memory (no database row per report). Over the limit, or
  malformed, the request is only counted as dropped.
- Each violation is reduced to its directive, the blocked source as an **origin or keyword** (`inline`, `eval`,
  `data`) and the page's **path**. No query string, no URL path of the blocked resource, no IP, no account.
- One log line per directive and source a minute (`throttledLogger`, scope `csp`): `would block img-src
  https://x.example on /@alice/post` (report-only) or `blocked …` (enforce).
- `/api/health` → `csp: { mode, reports: { total, dropped, violations } }` (the 50 most frequent keys).

## 5. Checked

A headless Chromium run (2027-01-01, production build, every outside request blocked in the browser so no third
party was contacted, except the two player iframes noted below) recorded `securitypolicyviolation` events on: home
(Hot and New), snaps, a profile and its snaps, comments and wallet tabs, a mirrored post, a post the server could
not read, an unknown community (404), a topic, Videos, Shorts, witnesses, proposals, communities, search, login,
`/dev/ui` with its composers and demos, the pt-BR and es pages, and the offline page. Report-only: **0 violations**.
Also: wallet login with Keychain (a stand-in extension that cancels) loads the wallet library with no violation;
HiveAuth opens its `wss://` relay (allowed; the connection itself was blocked in the browser); pressing the YouTube,
3Speak and video-file facades opens the players with no violation (the iframes did load from YouTube and 3Speak:
the browser's block does not reach cross-origin frames). With `CSP_MODE=enforce` the same pages render, navigate
and log in the same way, 0 violations.

Next.js's built-in client error page ("Application error", only after a client crash) inserts one fixed
`<style>` (`errorThemeCss`) without a nonce; it is allowed by hash (`LIBRARY_STYLE_HASHES`, a test recomputes it
from the installed Next.js), so it is styled in `enforce` too.

Re-checked 2027-01-02 after the browser chain reads shipped (production build, fakes for HafSQL and the Hive API
nodes, the browser's node calls answered in the browser): the post shell, the account shell (known and unknown
account), a mirrored post with the browser thread and author card, a reply's permalink, every profile section,
an unknown community, pt-BR and es pages, home, snaps, videos, shorts, communities, a community, a topic, search,
witnesses, proposals, login, privacy, `/dev/ui` and `/dev/ui/shell`: **0 violations** in report-only and in
`enforce`. The browser's node calls go to `PUBLIC_HIVE_NODES`, the same list connect-src is built from; the lazy
renderer chunk is a script file (`'self'`); the shell and marked pages get the page's policy and nonce like any
other page. `/dev/ui/shell` throws React #418 (a hydration mismatch in that demo page) with the policy off as
well: not a policy matter.
