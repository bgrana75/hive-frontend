/**
 * Reproduces a HafSQL outage under crawler load, with no network beyond localhost
 * (docs/HAFSQL_NOTES.md §16 "Outage bounds"):
 *
 * - a fake HafSQL on 127.0.0.1 that accepts TCP connections and never answers (a hung node: the pg
 *   pool's connect waits its `connectionTimeoutMillis`, as in the 2027-01-01 incident);
 * - a fake Hive API node on 127.0.0.1 that answers every call after `--rpc-delay` ms with "does not
 *   exist" (a valid, quick fallback answer);
 * - the REAL gateway (`src/server/hafsql`: pg pool, client, breaker, readWithFallback) and the real
 *   DAL reads a crawler's page load makes for a page outside the mirror: the proxy's existence check
 *   and the page's read of a post (`chainContentPresence` / `chainContentByKey`), a profile
 *   (`accountPresence`), and the profile's posts past the mirror (`authorChainPage`).
 *
 * `--rate` page loads per second arrive for `--seconds`, each for a distinct key, and each holds
 * `--payload-kb` of heap (a stand-in for its render) until every read it made has settled. Printed
 * every 5 s: page loads still held, the pool's waiters, heap used. Then a drain period.
 *
 *   node --conditions=react-server --import tsx scripts/hafsql-outage-repro.ts [--rate 10] [--seconds 60]
 *     [--payload-kb 1024] [--rpc-delay 300] [--drain 30]
 */
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer, type AddressInfo, type Socket } from "node:net";

import { Pool } from "pg";

const arg = (name: string, fallback: number) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? Number(process.argv[at + 1]) : fallback;
};
const RATE = arg("rate", 10);
const SECONDS = arg("seconds", 60);
const PAYLOAD_KB = arg("payload-kb", 1024);
const RPC_DELAY_MS = arg("rpc-delay", 300);
const DRAIN_SECONDS = arg("drain", 30);
/** The proxy waits this long for its existence check (src/proxy.ts), then lets the page render. */
const PROXY_WAIT_MS = 1_500;

const listen = (server: { listen: (port: number, host: string, cb: () => void) => unknown; address: () => unknown }) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

// ---------------------------------------------------------------------------------------------
// A minimal PostgreSQL wire protocol server (enough for `pg`: trust auth, simple and extended
// queries, no rows), for `--mode slow`: every statement answers after a delay, and a statement that
// would run past its `SET LOCAL statement_timeout` fails with 57014 at that time, as the node does.

const message = (type: string, body: Buffer = Buffer.alloc(0)) => {
  const head = Buffer.alloc(5);
  head.write(type, 0, "latin1");
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
};
const cstring = (text: string) => Buffer.from(`${text}\0`, "utf8");
const int32 = (value: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(value);
  return b;
};
const ready = () => message("Z", Buffer.from("I"));
const complete = (tag: string) => message("C", cstring(tag));
const statementTimeout = () =>
  message("E", Buffer.concat([cstring("SERROR"), cstring("C57014"), cstring("Mcanceling statement due to statement timeout"), Buffer.from([0])]));

function slowPostgres(socket: Socket, queryDelayMs: () => number, controlDelayMs: number) {
  let buffer = Buffer.alloc(0);
  let started = false;
  let timeoutMs = Number.POSITIVE_INFINITY;
  let pending = Buffer.alloc(0);
  /** Statements run one at a time per connection, like a backend. */
  let queue = Promise.resolve();
  const later = (ms: number, write: () => void) => {
    queue = queue.then(() => new Promise<void>((resolve) => setTimeout(() => (socket.destroyed ? null : write(), resolve()), ms)));
  };
  socket.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (!started) {
        if (buffer.length < 4) return;
        const length = buffer.readInt32BE(0);
        if (buffer.length < length) return;
        buffer = buffer.subarray(length);
        started = true;
        socket.write(Buffer.concat([message("R", int32(0)), message("K", Buffer.concat([int32(1), int32(1)])), ready()]));
        continue;
      }
      if (buffer.length < 5) return;
      const type = String.fromCharCode(buffer[0]);
      const length = buffer.readInt32BE(1);
      if (buffer.length < length + 1) return;
      const body = buffer.subarray(5, length + 1);
      buffer = buffer.subarray(length + 1);
      if (type === "Q") {
        const text = body.toString("utf8", 0, body.length - 1);
        const set = /statement_timeout = (\d+)/.exec(text);
        if (set) timeoutMs = Number(set[1]);
        if (text.startsWith("COMMIT") || text.startsWith("ROLLBACK")) timeoutMs = Number.POSITIVE_INFINITY;
        const tags = text.startsWith("BEGIN") ? [complete("BEGIN"), complete("SET")] : [complete(text.split(" ")[0])];
        later(controlDelayMs, () => socket.write(Buffer.concat([...tags, ready()])));
      } else if (type === "P") pending = Buffer.concat([pending, message("1")]);
      else if (type === "B") pending = Buffer.concat([pending, message("2")]);
      else if (type === "D") pending = Buffer.concat([pending, message("n")]);
      else if (type === "E") {
        /* answered at Sync */
      } else if (type === "S") {
        const answer = pending;
        pending = Buffer.alloc(0);
        const delay = queryDelayMs();
        if (delay >= timeoutMs) later(timeoutMs, () => socket.write(Buffer.concat([answer, statementTimeout(), ready()])));
        else later(delay, () => socket.write(Buffer.concat([answer, complete("SELECT 0"), ready()])));
      } else if (type === "X") socket.end();
    }
  });
}

async function main() {
  // --mode hang: connections are accepted and never answered (the pool's connect times out).
  // --mode slow: connections work; every query takes about --query-ms (exponential), so many end
  // at their statement timeout and some answer late: a node that is slow but not down.
  const mode = process.argv.includes("--mode") ? process.argv[process.argv.indexOf("--mode") + 1] : "hang";
  const queryMs = arg("query-ms", 4_000);
  const sockets = new Set<Socket>();
  const hafsqlServer = createTcpServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
    if (mode === "slow") slowPostgres(socket, () => -Math.log(1 - Math.random()) * queryMs, 170);
  });
  const hafsqlPort = await listen(hafsqlServer);

  // A Hive API node that knows nothing (every key "does not exist"), after a delay.
  let rpcCalls = 0;
  const rpcServer = createHttpServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      rpcCalls += 1;
      const id = (JSON.parse(body) as { id: number }).id;
      setTimeout(() => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32602, message: "Post does not exist" }, id }));
      }, RPC_DELAY_MS);
    });
  });
  const rpcPort = await listen(rpcServer);

  // The gateways read these once, at first use (src/config/env.ts).
  Object.assign(process.env, {
    HAFSQL_HOST: "127.0.0.1",
    HAFSQL_PORT: String(hafsqlPort),
    HAFSQL_DB: "haf",
    HAFSQL_USER: "repro",
    HAFSQL_PASSWORD: "repro",
    HAFSQL_SSL: "false",
    HIVE_RPC_NODES: `http://127.0.0.1:${rpcPort}`,
  });

  // The pool is created inside the gateway; keep a handle to read its waiter counts.
  let pool: Pool | undefined;
  const connect = Pool.prototype.connect;
  Pool.prototype.connect = function (this: Pool, ...args: unknown[]) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the harness reads the gateway's pool counts
    pool = this;
    return (connect as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof Pool.prototype.connect;

  // Count log lines instead of printing thousands of them.
  let logLines = 0;
  console.log = () => void (logLines += 1);
  console.error = () => void (logLines += 1);
  const print = (line: string) => process.stdout.write(`${line}\n`);

  const { chainContentByKey, chainContentPresence, authorChainPage } = await import("@/domain/content/content.data");
  const { accountPresence } = await import("@/domain/user/user.data");
  const { hafsql, fallbackReader } = await import("@/server/hafsql");

  let held = 0;
  let maxHeld = 0;
  let started = 0;
  let finished = 0;
  let pageErrors = 0;
  const holds: number[] = [];

  const pageLoad = async (i: number) => {
    const startedAt = Date.now();
    // What a render keeps alive until its reads settle (stand-in; the real size is unknown).
    const render = Array.from({ length: (PAYLOAD_KB * 1024) / 64 }, (_, n) => ({ n, s: `r${i}` }));
    held += 1;
    maxHeld = Math.max(maxHeld, held);
    const author = `user${i}`;
    const reads: Promise<unknown>[] =
      i % 2 === 0
        ? [
            // A post page: the proxy's check (waited for at most PROXY_WAIT_MS), then the page's own read.
            Promise.race([chainContentPresence(author, `post-${i}`), new Promise((r) => setTimeout(r, PROXY_WAIT_MS))]).then(() =>
              chainContentByKey(author, `post-${i}`),
            ),
          ]
        : [
            // A profile page: the header, and the posts past the mirror.
            accountPresence(author),
            authorChainPage(author, "post", { beforeId: null, createdBefore: null }, 20),
          ];
    const results = await Promise.allSettled(reads);
    if (results.some((r) => r.status === "rejected")) pageErrors += 1;
    render.length = 0;
    held -= 1;
    finished += 1;
    holds.push(Date.now() - startedAt);
  };

  const statsLine = (label: string) => {
    const heap = Math.round(process.memoryUsage().heapUsed / 1048576);
    const gateway = "stats" in hafsql && typeof hafsql.stats === "function" ? ` gateway=${JSON.stringify(hafsql.stats())}` : "";
    print(
      `${label} started=${started} finished=${finished} held=${held} (max ${maxHeld}) pool: total=${pool?.totalCount ?? 0} waiting=${pool?.waitingCount ?? 0} heap=${heap}MB rpcCalls=${rpcCalls} fallbacks=${fallbackReader.stats().total} logLines=${logLines}${gateway}`,
    );
  };

  print(`mode=${mode} queryMs=${queryMs} rate=${RATE}/s seconds=${SECONDS} payload=${PAYLOAD_KB}KB rpcDelay=${RPC_DELAY_MS}ms`);
  const t0 = Date.now();
  const arrivals = setInterval(() => void pageLoad(started++), 1000 / RATE);
  const sampler = setInterval(() => statsLine(`t=${Math.round((Date.now() - t0) / 1000)}s`), 5_000);
  await new Promise((r) => setTimeout(r, SECONDS * 1000));
  clearInterval(arrivals);
  print("-- arrivals stopped, draining --");
  await new Promise((r) => setTimeout(r, DRAIN_SECONDS * 1000));
  clearInterval(sampler);
  statsLine("end");

  holds.sort((a, b) => a - b);
  const pct = (p: number) => holds[Math.min(holds.length - 1, Math.floor((p / 100) * holds.length))] ?? 0;
  print(`page hold ms: p50=${pct(50)} p90=${pct(90)} p99=${pct(99)} max=${holds.at(-1) ?? 0}; pages with an error=${pageErrors}`);
  print(`held at peak × payload ≈ ${Math.round((maxHeld * PAYLOAD_KB) / 1024)} MB of render state alive at once`);

  await hafsql.end().catch(() => {});
  for (const socket of sockets) socket.destroy();
  hafsqlServer.close();
  rpcServer.close();
  rpcServer.closeAllConnections();
  process.exit(0);
}

void main();
