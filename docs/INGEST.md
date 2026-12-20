# Ingest — mirroring Hive into our database

> **Status: built 2026-12-19 (feature/ingest).** Runs as `pnpm ingest`, one pass then exit. Not yet scheduled on
> the server; a systemd timer will run it every few minutes.

The feed never reads the public HafSQL node at request time (CLAUDE.md §6). This job copies what the feed needs into
our PostgreSQL: recent posts and snaps, communities, and likes.

## 1. How it runs

`pnpm ingest` runs `src/jobs/ingest.ts` in plain Node, outside Next.js:

```
node --conditions=react-server --env-file-if-exists=.env --import tsx src/jobs/ingest.ts
```

- **tsx** runs the TypeScript directly and resolves the `@/` alias from `tsconfig.json`, so the job imports the same
  gateways and data access layer as the app. Nothing is duplicated or compiled separately.
- **`--conditions=react-server`** makes `import "server-only"` resolve to that package's empty build, as it does in
  Next.js server code. Without it the import throws outside Next.
- **`--env-file-if-exists=.env`**: Node loads `.env` itself; `src/config/env.ts` still parses it once. Node 22.9 or
  later.
- Exit code 1 when any stream failed. Each stream is independent: one failing does not stop the others.

Why a script and not a route handler hit by a timer: a pass can take minutes (the first one about two), which does
not fit a request; a script needs no secret to protect an endpoint, no running web server, and fails visibly through
its exit code. The scheduler (systemd timer, later) must not start a pass while one is running (a `oneshot` service
does not overlap); if two ever do, the cursor check below rolls the later one back rather than writing twice.

Migrations: `pnpm db:migrate` (`prisma migrate deploy`) applies `prisma/migrations`. Write a new one with
`pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script -o
prisma/migrations/<timestamp>_<name>/migration.sql` against a database that has every earlier migration applied
(an empty diff means the database matches the schema). `migrate dev` and `--from-migrations` need a shadow
database, which the server role may not be allowed to create.

## 2. Streams

Run in this order on every pass. Code lives with its entity, in `*.data.ts` files (CLAUDE.md §4).

| Stream | Source | Cursor | Code |
|---|---|---|---|
| `communities` | `hivemind_app.hive_communities`, all rows, paged by id | last id of a sync in progress, null between syncs | `community.data.ts` `syncCommunities` |
| `content` | `hafsql.comments_table`: root posts and snaps, paged by id | last comments_table id stored | `content.data.ts` `ingestContent` |
| `likes` | `hafsql.operation_custom_json_view`, `custom_id = 'like'`, paged by op id | last operation id (text: beyond JS safe integers) | `like.data.ts` `ingestLikes` |
| `refresh` | `hafsql.comments_table` for every mirrored item younger than `REFRESH_WINDOW_HOURS` | none (a full pass) | `content.data.ts` `refreshContent` |
| `excerpts` | our `content` table (stored bodies) | none (rows with `excerpt IS NULL`) | `content.data.ts` `backfillExcerpts` |
| `retention` | our `content` table | none | `content.data.ts` `pruneContent` |

- **Communities** are re-synced at most every `COMMUNITY_SYNC_INTERVAL_HOURS` (6). There are about 4,300.
- **Content**: root posts (except the containers' own posts) and snaps (top-level replies to a `SNAP_CONTAINERS`
  account), not deleted. The first run starts `BACKFILL_DAYS` (7) back.
- **Likes** follow `docs/LIKES_SPEC.md` §3 exactly: `parseLikeOperation` (rules 1, 2, 4, 5), target existence and
  ordering in `planLikeChanges` (rule 3, latest operation wins, repeats change nothing). The target check reads
  `hafsql.comments_table` (posts, snaps and replies can all be liked). `like_count` is kept in the same transaction.
- **Refresh** re-reads, for content younger than 7.5 days: the deleted flag, payout, reply counts, and the whole row
  of anything edited since we stored it (`last_edited` newer than ours). Reply counts: posts count every non-deleted
  reply in the thread; snaps count direct replies (a snap's root is the container). Human repliers exclude the
  author and `REPLY_BOT_ACCOUNTS`.
- **Excerpts**: the content mapper stores `excerpt` (plain-text preview, `excerptOf`) with every row it writes.
  This stream derives it for rows that have none, from the body we already store, with no HafSQL query: rows
  from before the column existed (migration `20261220000000_content_excerpt`) and, after a change of the excerpt
  rule, every row (the migration that changes the rule sets the column to NULL). A no-op otherwise. Feeds derive
  the excerpt on read for a row that has none yet, so deploy order does not matter.
- **Retention** deletes content older than `RETENTION_DAYS` (30). Likes are kept: a like never expires.

All constants are in `src/domain/ingest/ingest.ts`; the container and bot lists in `src/domain/content/content.ts`.

## 3. Guarantees

- **Resumable.** A page of rows and its cursor are written in one transaction (`commitPage`). Killing a pass loses
  at most the page in flight, which the next pass reads again.
- **Idempotent.** Writes are `INSERT … ON CONFLICT DO UPDATE … WHERE (columns) IS DISTINCT FROM (new values)`
  (`bulkUpsert`, `bulkUpdate`), so a row that has not changed on chain is not touched; `updated_at` moves only on a
  real change. Re-reading pages already stored writes only rows whose payout, edits or deletion changed since.
- **No double writers.** `commitPage` moves the cursor only if it still holds the value the page started from;
  otherwise the page is rolled back (`IngestConflictError`).
- **Gentle on HafSQL.** All access through `hafsql.query` (pool of 5, retry, circuit breaker), sequential, indexed
  or id-bounded queries, `PAGE_PAUSE_MS` between pages.

## 4. Measured (2026-12-19, dev machine, database through an SSH tunnel)

| Pass | Result |
|---|---|
| First (7-day backfill) | 4,268 communities; 12,393 posts and snaps in 62 pages; refresh set reply stats on 6,521. 138 s in all; HafSQL 89 queries, 78 s. |
| Second (2 min later) | 2 new items; refresh wrote 15 changed rows (new replies, payouts). 28 s, of which refresh 24 s. |
| Killed after 7 s, rerun | the cursor had advanced by the pages committed; the rerun continued from there. |

Content pages cost about 0.9 s on HafSQL (bodies, ~1 MB) and 0.7 s writing through the tunnel. The refresh is ~19
HafSQL queries (13 key lookups, 1 thread aggregate over the window's id range, 5 snap-reply lookups).

## 5. Known gaps

- **Language** is not available from HafSQL cheaply; `content.language` stays null until detection (PLAN 7.1).
  Communities carry a declared `lang`, which is not the post's language.
- **Edits after the refresh window** are not picked up (rare; such content leaves the feed after 7 days anyway).
- **Deeper replies to snaps** are not in a snap's reply count (direct replies only).
- **Human repliers** rely on a hand-kept bot list. A better signal (reply-rate per account, app names) can replace
  it in one place.
- **The `required_auths` field** of a like is not checked; LIKES_SPEC §3 does not mention it.
