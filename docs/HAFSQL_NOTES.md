# HafSQL notes — what we use beyond the `hafsql-hive` skill

> Companion to the `hafsql-hive` skill (github.com/rantree-hive/hafsql-hive). Read the skill first; this file only
> adds what it does not cover. Everything here was run against the public instance
> (`hafsql-sql.mahdiyari.info`) on **2026-12-19**. Timings are single runs on a shared node, so treat them as
> "fast" or "slow", not as benchmarks. Schemas can change with a HafSQL or hivemind release: re-check before relying
> on a column.

## 1. Traps found while probing

| Trap | Symptom | Fix |
|---|---|---|
| `hivemind_app.*` time columns (`created_at`, `payout_at`, …) are `timestamp` **without** time zone, holding UTC. node-postgres reads them as local time. | Times off by the server's UTC offset (we saw 8 hours). `hafsql.comments.created` is `timestamptz` and is correct. | Select `created_at AT TIME ZONE 'utc'`, or set the `pg` type parser for OID 1114 to parse as UTC, once, in `src/server/hafsql`. |
| `statement_timeout` as a connection startup parameter | `unsupported startup parameter: statement_timeout` (also when passed in `options`). The node sits behind a pooler. | See the next row. |
| A plain `SET statement_timeout = …` after connecting (the skill's §15 pool code) | **Silently has no effect.** The pooler runs in transaction mode: consecutive statements on one client land on different backends (`pg_backend_pid()` changed between queries, and `current_setting('statement_timeout')` stayed at the server default of 45 s). | `BEGIN READ ONLY; SET LOCAL statement_timeout = N` in one round trip, then the query, then `COMMIT`. Verified: a 200 ms limit cancels a long query with 57014. `src/server/hafsql` does this. Costs one extra round trip (~165 ms from the dev machine). |
| `hafsql.reblogs … WHERE account_name = $1 ORDER BY created_at DESC` | 4 s | Use `hivemind_app.hive_feed_cache` (§4) for "what this account posted or reblogged, newest first". |
| `count(*)` on `hafsql.follows` for a popular account | ~0.9 s for 33k followers | Read `followers` / `following` from `hivemind_app.hive_accounts_info_view`. |
| `hivemind_app.hive_notification_cache` | Only holds about the last 90 days | Fine for a notifications tab; not a history source. |
| `hafsql.comments.id` vs `hivemind_app.hive_posts.id` | Different id spaces | Join on author + permlink, never on id. |

## 2. Social graph

All `hafsql` social relations are views over hivemind tables, with account names already joined in.

| Need | Query on | Columns | Index used | Timing |
|---|---|---|---|---|
| Who A follows | `hafsql.follows WHERE follower_name = $1` | `follower_name`, `following_name`, `block_num` | unique `(follower, following)` | 360 ms for 1,722 rows |
| Does A follow B | `hafsql.follows WHERE follower_name = $1 AND following_name = $2` | | same | 166 ms |
| A's followers | `hafsql.follows WHERE following_name = $1` | | `(following)` | paginate; count is slow |
| Who A mutes | `hafsql.mutes WHERE muter_name = $1` | `muter_name`, `muted_name` | `muted_pkey (follower, following)` | 174 ms |
| A's follows and mutes together (the Following feed) | `(… follows WHERE follower_name = $1 LIMIT $2) UNION ALL (… mutes WHERE muter_name = $1 LIMIT $2)` | `name`, `muted` | both primary keys, index-only | 167–390 ms for 70 to 1,950 rows (2026-12-22, `readFollowGraph` in `src/domain/feed/following.data.ts`) |
| Blacklists | `hafsql.blacklists` | `blacklister_name`, `blacklisted_name` | | not timed |
| Shared mute lists | `hivemind_app.muted` / `follow_muted` | see §11 | `(following)` | 0.11 s for 2,400 authors |
| Reblog count of a post | `hivemind_app.hive_reblogs WHERE post_id = …` | | `(post_id)` | 168 ms |

There is no timestamp on follows, only `block_num`.

**The follow operation** (checked against real operations in `hafsql.operation_custom_json_view`, custom_id
`follow`, 2026-12-22): follow is `["follow",{"follower":"web3-tester-lab","following":"dilshadi4","what":["blog"]}]`,
unfollow the same with `"what":[]`, signed with `required_posting_auths: [follower]`. The same id carries
`["reblog",{account,author,permlink}]`. Mute is `what: ["ignore"]` (not offered yet).

**The viewer's state** (`src/domain/viewer/viewer.data.ts`, measured 2026-12-22 for one account and 40 recent
posts, each about one round trip of ~165 ms, so read at request time, cached 30 s per viewer):

| Need | Query | Timing |
|---|---|---|
| The viewer's votes on a page | `hivemind_app.hive_votes_view v JOIN unnest($2::text[], $3::text[]) k(author, permlink) ON … WHERE v.voter = $1` (unique index `(voter_id, author_id, permlink_id)`) | 169–191 ms |
| Whom of these authors they follow | `hafsql.follows WHERE follower_name = $1 AND following_name = ANY($2)` | 184 ms |
| Which of these communities they joined | `hafsql.community_subs WHERE account_name = $1 AND community_name = ANY($2)` | 169–175 ms |

`hive_votes_view` columns: `voter, author, permlink, percent, rshares, weight, num_changes, is_effective`.
`hivemind_app.hive_posts.vote_rshares` equals the sum of the votes' rshares (net rshares; checked), so a comment
can be deleted when `children = 0 AND vote_rshares <= 0` and it is not paid out.

## 3. Communities

| Need | Query on | Notes | Timing |
|---|---|---|---|
| Community details | `hivemind_app.hive_communities WHERE name = $1` | `title`, `about`, `description`, `flag_text`, `subscribers`, `num_authors`, `num_pending`, `rank`, `lang`, `is_nsfw`, `settings` (jsonb) | 168 ms |
| Directory | `… WHERE rank > 0 ORDER BY rank` | 4,268 communities in total on 2026-12-19 (an earlier count said 5,487). There is a GIN full-text index on `title || about` (English config). | 166 ms |
| A user's subscriptions | `hafsql.community_subs WHERE account_name = $1` | `community_name`, `created_at` | 168 ms |
| Moderators and roles | `hafsql.community_roles WHERE community_name = $1 AND role_id >= 4` | `role` is text: `owner` (8), `admin` (6), `mod` (4), `member` (2), `guest` (0), `muted` (-2). `title` is the user's flair. | 166 ms |
| Posts in a community, newest | `hafsql.comments WHERE parent_author = '' AND category = $1 AND NOT deleted ORDER BY id DESC` | Index `(category, id)`. Simplest form, gives body and tags directly. | 207 ms |
| Same, with moderation flags | `hivemind_app.hive_posts WHERE community_id = … AND NOT is_pinned AND depth = 0 AND counter_deleted = 0 ORDER BY id DESC` | Needs joins to `hive_accounts` and `hive_permlink_data` for author and permlink. | 170 ms |
| Pinned posts | `hivemind_app.hive_posts WHERE community_id = … AND is_pinned AND counter_deleted = 0` | Partial index exists. | 168 ms |

**The community page's extras in one query** (2026-12-23, `getCommunityExtras` in `community.data.ts`): `flag_text`
(the rules), the team (`hafsql.community_roles`, `role_id >= 4`, limit 30) and the pinned post keys
(`hive_posts.is_pinned`, limit 5) as `json_agg` subqueries over `hive_communities WHERE name = $1`: 185 ms round
trip on hive-167922 (6 team members, 4 pins). Cached 15 minutes per community. On LeoFinance the owner role
belongs to the community account itself (`hive-167922`). Pinned posts are often older than our mirror; the
page reads them by key (`chainContentByKey`).

A viewer's joined communities for the "Your communities" lists: `hafsql.community_subs WHERE account_name = $1
ORDER BY created_at DESC LIMIT 200` (one round trip, cached 30 s per viewer like the viewer state).

**Joining and leaving** (custom_id `community`, real operations 2026-12-22): `["subscribe",{"community":"hive-193552"}]`
and `["unsubscribe",{"community":"hive-130906"}]`, posting auth of the member. The same id carries moderation
ops (`setRole`, `mutePost`, `unmutePost` …), which we never sign.

## 4. Post state and ranking (hivemind)

`hivemind_app.hive_posts` carries what `hafsql.comments` lacks:

- **Moderation:** `is_muted`, `muted_reasons`, `is_hidden`, `is_pinned`, `is_nsfw` (meanings in §11).
- **Counts:** `children` (reply count), `total_votes`, `net_votes`.
- **Ranking scores:** `sc_hot`, `sc_trend`, both indexed for unpaid root posts.

Look a post up by author and permlink:

```sql
SELECT hp.id, hp.is_muted, hp.is_pinned, hp.is_nsfw, hp.children, hp.total_votes, hp.sc_hot, hp.sc_trend
FROM hivemind_app.hive_posts hp
JOIN hivemind_app.hive_accounts ha       ON ha.id = hp.author_id
JOIN hivemind_app.hive_permlink_data pd  ON pd.id = hp.permlink_id
WHERE ha.name = $1 AND pd.permlink = $2 AND hp.counter_deleted = 0;      -- 166 ms
```

Chain-wide Hot (same shape with `sc_trend` for Trending), 167 ms:

```sql
… WHERE NOT hp.is_paidout AND hp.counter_deleted = 0 AND hp.depth = 0
ORDER BY hp.sc_hot DESC, hp.id DESC LIMIT 20
```

`sc_hot` and `sc_trend` are payout-driven, so they reflect votes. We use them as a fallback sort only, never as an
interest signal (CLAUDE.md §6).

**Blog feed with reblogs:** `hivemind_app.hive_feed_cache (account_id, post_id, created_at)` lists everything an
account posted or reblogged, indexed `(account_id, created_at DESC, post_id DESC)`. 168 ms.

**Tags:** `hivemind_app.hive_post_tags (tag_id, post_id DESC)` with `hive_tag_data` gives newest posts for a tag in
194 ms. `hafsql.comments.tags @> …` (GIN) also works and returns the body in one step.

## 5. Comment trees

**Do not read a thread by its root key with a LIMIT.** `WHERE root_author = $1 AND root_permlink = $2 ORDER BY id
LIMIT n` uses the root index but must fetch and sort every row of the thread before the limit: on
`waivio.updates06/kws-hashtag` (479,146 replies, 18.4 MB of bodies) it hit the 30 s statement timeout, and even a
`count(*)` took 11.8 s. Fine for small threads (174 ms), unbounded for big ones.

**Walk down the parent index instead** (what `src/domain/comment/comment.data.ts` does): a recursive CTE from the
anchor row (post or comment, by the unique key) joining children on `(parent_author, parent_permlink)`, with the
LIMIT outside. Postgres stops the walk once it has enough rows, the order is breadth first (every direct reply
before any reply-to-a-reply), so a cut never leaves a reply without its parent.

```sql
WITH RECURSIVE t AS (
  SELECT c.id, c.author, c.permlink, c.parent_author, c.parent_permlink, c.deleted, 0 AS level
  FROM hafsql.comments_table c WHERE c.author = $1 AND c.permlink = $2
  UNION ALL
  SELECT c.id, …, t.level + 1
  FROM t JOIN hafsql.comments_table c ON c.parent_author = t.author AND c.parent_permlink = t.permlink
  WHERE NOT t.deleted AND t.level < 50
), page AS (SELECT * FROM t WHERE NOT deleted LIMIT 1001)
SELECT … FROM page JOIN hafsql.comments_table c ON c.id = page.id   -- bodies only for the page
  LEFT JOIN … hivemind flags and author standing (§11), all by unique indexes
```

Measured 2026-12-20 (EXPLAIN ANALYZE on the public node; wall time from a dev machine, bodies included):

| Thread | Replies | Rows | Execution | Wall |
|---|---|---|---|---|
| `waivio.updates06/kws-hashtag` | 479,146 | 1,001 | 657 ms cold, 16 ms warm | 1.28 s |
| `hive-grove/hivegrove-campfire-2026-12-14` | 1,217 | 1,001 | 78 ms cold, 21 ms warm | 0.88 s |
| `aafeng/macbook` | 7 | 8 | 0.4 ms | 0.17 s |
| one comment's subtree (`sacra97/hg-msg-mxminw3x`) | 6 | 7 | 0.4 ms | 0.17 s |

`hivemind_app.hive_posts.children` is the number of replies at every depth (1,217 for the campfire thread, checked
against the walk), so a page can say "N more replies" for what it did not load. Largest threads in our 30-day mirror
on that day: 1,294; daily "campfire" threads 755–1,217.

## 6. Snaps (microblog)

Snaps are replies to container posts owned by four accounts. Volume on 2026-12-19 was about 750 a day:
`ecency.waves` 301, `peak.snaps` 258, `sportsbites` 133, `leothreads` 56.

| Need | Query | Timing |
|---|---|---|
| Merged timeline | `hafsql.comments WHERE parent_author = ANY($containers) AND created > now() - interval '2 days' AND NOT deleted ORDER BY created DESC` | 173 ms |
| Following timeline | add `AND author = ANY($following)`; tested with 20 authors over 7 days | 215 ms |
| Replies to a snap | the comment-tree query in §5 does not apply (root is the container); use `(parent_author, parent_permlink)` and walk down | not timed |

Container accounts are an observation, not a chain rule (see the skill §18). Keep the list in one constant.
Not yet tested: the Following timeline with a realistic list of 1,000+ authors. If it is slow, the snaps mirror in
our own DB answers it.

## 7. Notifications

`hivemind_app.hive_notification_cache`: `dst` (recipient account id), `src`, `type_id`, `score`, `created_at`,
`payload`, `post_id`, `community`, `community_title`. Index `(dst, score)`.

```sql
SELECT n.type_id, n.created_at AT TIME ZONE 'utc' AS created, n.score, n.payload, sa.name AS src
FROM hivemind_app.hive_notification_cache n
LEFT JOIN hivemind_app.hive_accounts sa ON sa.id = n.src
WHERE n.dst = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
ORDER BY n.id DESC LIMIT 30;                                             -- 265 ms
```

`type_id` 17 is a vote (payload is the vote value). The full type table is not mapped yet; take it from the
hivemind source before building the notifications tab. Mentions are also in `hivemind_app.hive_mentions`.

## 8. Search

The node has ParadeDB `pg_search` 0.25.3 with a BM25 index on `hivemind_app.hive_post_data (title, body)`, limited
to root posts.

- `SELECT id FROM hivemind_app.hive_post_data WHERE body @@@ 'skateboarding' LIMIT 10` works: 726 ms.
- Ordering by `paradedb.score(id)` failed with "Unsupported query shape". Ranked search needs more work, or a newer
  query form, before we can depend on it.
- `pgvector` 0.8.6 is installed on the node, but we have read-only access, so embeddings live in our own database.

Plan of record stays a full-text index on our own post mirror. Revisit this if ranked BM25 can be made to work.

## 9. Custom JSON ingest (for likes)

Reading all operations for one custom id since a point in time is fast. Tested with `follow` as a stand-in, last
hour, 287 ms:

```sql
SELECT id, required_posting_auths, json
FROM hafsql.operation_custom_json_view
WHERE custom_id = $1 AND id > $2          -- $2 = last ingested id, or hafsql.id_from_timestamp(...) on first run
ORDER BY id LIMIT 500;
```

`id` is a bigint beyond JavaScript's safe integer range and arrives as a string. Keep it a string or `BigInt` as the
ingest cursor. Note that the `follow` id also carries reblogs (`["reblog", {...}]`).

## 10. Mirroring content (the ingest job)

Probed 2026-12-19 while building `docs/INGEST.md`.

- **`hafsql.comments` is a view over `hafsql.comments_table`** with per-row lateral joins (latest comment options,
  and vote rshares from `hafd.operations` when those columns are selected). The table holds every column the
  mirror needs (`metadata` is the view's `json_metadata`, `payout` its `total_payout_value`). A 7-day reply
  aggregate took **1,750 ms on the view and 218 ms on the table**, so the ingest reads the table.
- **`comments_table.id` increases with chain order** and is never reused; edits update the row in place
  (`last_edited`), deletions set `deleted`. So "new content since X" is `id > cursor ORDER BY id`, using the
  primary key; edits need a re-read of known rows.
- Volume: **about 8,000 comments a day** (56,500 in 7 days; 100 of them deleted). Root posts plus snaps are ~1,800
  a day, so the 7-day mirror is ~12,400 rows (39 MB with bodies).
- Indexes on `comments_table`: unique `(author, permlink)`, pk `(id)`, `(created, author, parent_author)`,
  `(parent_author, parent_permlink)`, `(root_author, root_permlink)`, `(category, id)`, `(author, created)`,
  `(author, id DESC)`, partial `(parent_author, deleted, id) WHERE parent_author = ''`, GIN `(tags)`.
- Lookups by a list of keys: `unnest($1::text[], $2::text[]) AS k(author, permlink) JOIN comments_table c ON …`
  uses the unique index; 1,000 keys per query in about 0.5–1 s.
- Payout columns are `numeric` with three decimals (HBD); `payout` is the total paid (author + curators +
  beneficiaries).
- `hivemind_app.hive_communities` had **4,268** rows (not 5,487 as §3 said earlier); `created_at` is zone-less UTC.
- `hafsql.operation_custom_json_view.timestamp` is zone-less UTC too (the gateway parses it as UTC).
- No `like` custom_json exists on chain yet (checked over 30 days).

## 11. Moderation: what Hive front-ends hide or grey (probed 2026-12-20)

Read from hivemind's own SQL on the node (`hivemind_postgrest_utilities.get_all_hot_ranked_posts`,
`create_bridge_post_object`, `create_muted_reasons_bitmask`, `hivemind_app.hive_accounts_view`,
`process_root_posts_batch`), then checked on real rows. This is what the bridge API
(`bridge.get_ranked_posts`, `get_post`) uses, so what PeakD, Ecency and hive.blog see.

**Muted reasons.** The bridge reports `stats.muted_reasons` as a list of reason ids, and accepts a
`muted_reasons_filter` list that is turned into a bitmask `1 << id`:

| id | bit | Meaning | Where it comes from |
|---|---|---|---|
| 0 | 1 | Muted by a community moderator (`mutePost`) | `hive_posts.muted_reasons`, set by `community_mute_post` |
| 1 | 2 | Non-member posting in a restricted community (journal / council type) | `hive_posts.muted_reasons`, set at insert (`process_root_posts_batch`) |
| 2 | 4 | Under a muted parent (replies only) | `hive_posts.muted_reasons`, propagated down the thread |
| 3 | 8 | Author's reputation at or below the grey line | computed at read: `hive_accounts_view.is_grayed` |
| 4 | 16 | Author has the muted role (-2) in the post's community | computed at read: `hive_roles.role_id = -2` |

- `hive_posts.is_muted` is true exactly when a stored reason is set (on 2026-12-20, of 7,893 unpaid
  root posts: 22 with reason bit 1, 2 with bit 2, none muted without a reason).
- **Grey** (`stats.gray` in the bridge) = `is_grayed OR is_muted OR role_id = -2`. Front-ends collapse
  or hide grey posts. `is_grayed` is defined in `hive_accounts_view` as raw reputation
  `<= -464800000000` (from `reptracker_app.account_reputations`), i.e. a display reputation of about 1
  or less. Of 2,417 authors in our 8-day mirror, 30 were grey (one, `web2.support`, had 213 posts) and
  68 had a negative raw reputation above the line (not grey; we do not filter them).
- **Hidden** (`stats.hide`) = `hive_posts.is_hidden`. No unpaid root post had it on 2026-12-20; mirrored
  anyway.
- The muted role does **not** mute a member's posts in an open (topic) community at insert time
  (`process_root_posts_batch` only mutes non-members of journal / council communities); the bridge
  flags them at read time, as reason 4.
- The bridge applies **no** filter for a logged-out call (`muted_reasons_filter` empty); front-ends
  grey the flagged posts themselves.

**Shared mute lists.** Personal mutes are `hivemind_app.muted` (`follower` mutes `following`; indexes
`(follower, following)` unique and `(following)`). Accounts can follow another account's mute list
(`hivemind_app.follow_muted`, 1,448 rows). The most followed lists on 2026-12-20: `hive.blog` (761
followers, 956 muted accounts) and `plentyofphish` (630 followers, 914 muted, phishing). Together
1,085 accounts; 8 of them had posted in the last week (bilpcoin troll accounts, a spammer). A personal
`blacklisted` table also exists (`themarkymark` blacklists 71,007 accounts), but no front-end applies
a blacklist without an observer, so we do not.

**What we mirror** (`content.moderation`, bits in `MODERATION`, src/domain/content/content.ts): the five
bridge reasons with the same bits, plus `hidden` (32) and `muteList` (64, the author is muted by
`SHARED_MUTE_LISTS`). The public feed leaves out any post with any bit set.

**Queries** (all through unique indexes):

```sql
-- Per item, with the refresh's state lookup in the same query (1,000 keys: 0.65 s)
SELECT c.author, c.permlink, …, hp.is_muted, hp.muted_reasons, hp.is_hidden, hr.role_id
FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
JOIN hafsql.comments_table c ON c.author = k.author AND c.permlink = k.permlink
LEFT JOIN hivemind_app.hive_accounts ha ON ha.name = c.author
LEFT JOIN hivemind_app.hive_permlink_data pd ON pd.permlink = c.permlink
LEFT JOIN hivemind_app.hive_posts hp ON hp.author_id = ha.id AND hp.permlink_id = pd.id AND hp.counter_deleted = 0
LEFT JOIN hivemind_app.hive_roles hr ON hr.account_id = ha.id AND hr.community_id = hp.community_id;

-- Per author (2,417 authors: 0.11 s)
SELECT v.name, v.is_grayed,
       EXISTS (SELECT 1 FROM hivemind_app.muted m WHERE m.following = v.id
               AND m.follower IN (SELECT id FROM hivemind_app.hive_accounts WHERE name = ANY($2))) AS listed
FROM hivemind_app.hive_accounts_view v WHERE v.name = ANY($1);
```

**What we do not mirror:**

- Observer-based filtering: a logged-in user's own mutes and the mute / blacklists they follow
  (`muted_accounts_by_id_view` per observer). That needs a session (PLAN phase 1), and is a per-user
  filter at read time, not a mirror column.
- Moderation changes after the refresh window (7.5 days): such posts have left the feed by then.
- Downvote-driven hiding: condenser greys posts with heavily negative net rshares. That is a vote
  signal, which we do not use (CLAUDE.md §6).

## 12. Replies (for reply counting and bot detection, 2026-12-20)

- About **45,000 replies in 7 days** (6,400 a day) outside snaps, 28 MB of bodies (average 628
  characters). Read once by id: `comments_table WHERE id > $1 AND NOT deleted AND parent_author <> ''
  AND parent_author <> ALL($containers) ORDER BY id LIMIT 1000` uses the primary key: 14 ms on the
  node, ~1 s round trip with bodies. A 7-day backfill is 45 pages, 77 s with the page pause.
- An all-replies aggregate per author over 7 days with the fingerprint computed in SQL took 3–6 s:
  fine for a one-off probe, too heavy to repeat. The ingest mirrors replies instead (`reply` table)
  and aggregates in our own database.

## 13. Wallet (probed 2026-12-22)

Balances do **not** come from HafSQL: Hive RPC (`condenser_api.get_accounts`, `get_savings_withdraw_from`,
`get_vesting_delegations`, `get_expiring_vesting_delegations`, `rc_api.find_rc_accounts`,
`get_dynamic_global_properties`, `get_current_median_history_price`) returns exact asset amounts at the head
block plus pending savings withdrawals and returning delegations, which HafSQL does not expose; HafSQL's balance
views lag by a block or more and carry HP as floating point. Two reads use HafSQL:

**Incoming delegations** (no RPC lists them by delegatee): `hafsql.delegations` (`delegator`, `delegatee`,
`vests` numeric with 6 places, `timestamp`), index on `delegatee`.

```sql
SELECT delegator, vests::text AS vests, "timestamp" FROM hafsql.delegations
WHERE delegatee = $1 ORDER BY vests DESC LIMIT 250;      -- 170–270 ms (ecency, leo.voter)
```

Checked: for gtg the rows sum to 108528.488851 VESTS, exactly `received_vesting_shares` from RPC.

**History**: the account's operation index walked newest first (skill §12), page picked in a MATERIALIZED CTE,
then joined to the bodies. Indexes used: `hafd.account_operations` unique (account_id, account_op_seq_no) and
(account_id, op_type_id). Op type ids: transfer 2, transfer_to_vesting 3, withdraw_vesting 4,
transfer_to_savings 32, transfer_from_savings 33, cancel_transfer_from_savings 34, claim_reward_balance 39,
delegate_vesting_shares 40, author_reward 51, curation_reward 52, interest 55, fill_vesting_withdraw 56,
fill_transfer_from_savings 59, return_vesting_delegation 62, comment_benefactor_reward 63, producer_reward 64.
Bodies are `{type, value}` with amounts as `{nai, amount, precision}`.

```sql
WITH page AS MATERIALIZED (
  SELECT ao.account_op_seq_no, ao.operation_id FROM hafd.account_operations ao
  WHERE ao.account_id = (SELECT id FROM hafd.accounts WHERE name = $1)
    AND ao.op_type_id = ANY($2::int[])
    AND ($3::bigint IS NULL OR ao.account_op_seq_no < $3::bigint)
  ORDER BY ao.account_op_seq_no DESC LIMIT 51)
SELECT p.account_op_seq_no::text AS seq, o.op_type_id, o.timestamp, o.body
FROM page p JOIN hafsql.haf_operations o ON o.id = p.operation_id
ORDER BY p.account_op_seq_no DESC;
```

Timings (public node, ~170 ms network round trip included): typical accounts (acidyo, theycallmedan, ecency,
starkerz, bgrana75) 170–710 ms for every filter. Accounts with millions of operations are slower for filters
whose types are rare relative to the account's total, because the planner walks the seq index backwards:
the transfers filter took 3.2–3.7 s on blocktrades and 2.5–3.4 s on gtg; filters on very rare types switch to
the (account_id, op_type_id) index (~300 ms). Forcing the op_type index (`ORDER BY seq + 0`) was worse for
frequent types (gtg rewards 5.3 s) and windowed scans did not help, so the plain query stays, with an 8 s
timeout, one attempt and a 60 s cache per page (tag `wallet:<account>`). The page shows the history behind
its own Suspense boundary, so a slow history never holds up the balances.

## 14. Not yet probed

- Comment tree timing on a post with thousands of replies.
- Following timeline with 1,000+ authors.
- Notification `type_id` meanings.
- `hafsql.market_bucket_*` (price history) and `hafsql.balances_history` (a balance chart, if ever wanted).
- `hivemind_app.hive_accounts_info_view` timing for profile pages.
