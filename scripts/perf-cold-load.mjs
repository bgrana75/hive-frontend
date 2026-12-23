#!/usr/bin/env node
/**
 * Times page loads against a running server and attributes each to its gateway reads.
 * No dependencies. docs/HAFSQL_NOTES.md §17 explains the method.
 *
 *   PERF_TRACE=true pnpm start > /tmp/perf.log 2>&1 &
 *   node scripts/perf-cold-load.mjs --log /tmp/perf.log /@acidyo /c/hive-167922 …
 *
 * For each path, one GET with a browser user agent (so metadata streams, as for people), reading
 * the HTML stream as it arrives:
 *   - ttfb:   first byte of the response (the static shell, plus anything ready with it)
 *   - shell:  the Suspense boundaries still pending in the first chunk (`<template id="B:n">`)
 *   - chunks: when each streamed boundary arrived (`<div hidden id="S:n">`)
 *   - full:   the end of the stream
 * then the server's `perf` lines (PERF_TRACE, src/server/perf-trace.ts) that started while the
 * request ran, as offsets from the request start, so sequential reads show as a staircase and
 * parallel ones as overlapping bars. Run one request at a time: attribution is by time window.
 *
 * A path is cold only the first time after the server starts (the `use cache` entries are in
 * memory): pass a fresh account / community / post per run, or restart the server. `--repeat n`
 * requests each path n times, so the 2nd and later rows show the cached (warm) cost.
 */

import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
let base = "http://localhost:3400";
let logFile = null;
let repeat = 1;
let json = false;
const paths = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--base") base = args[++i];
  else if (arg === "--log") logFile = args[++i];
  else if (arg === "--repeat") repeat = Number(args[++i]);
  else if (arg === "--json") json = true;
  else paths.push(arg);
}
if (paths.length === 0) {
  console.error("usage: perf-cold-load.mjs [--base url] [--log server.log] [--repeat n] [--json] path…");
  process.exit(2);
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function timeOne(path) {
  const started = Date.now();
  const response = await fetch(base + path, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "manual" });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let ttfb = null;
  let shellPending = 0;
  let bytes = 0;
  const boundaries = [];
  let carry = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const at = Date.now() - started;
    const text = carry + decoder.decode(value, { stream: true });
    bytes += value.byteLength;
    if (ttfb === null) {
      ttfb = at;
      shellPending = (text.match(/<template id="B:[0-9a-f]+"/g) ?? []).length;
    }
    for (const match of text.matchAll(/<div hidden id="S:([0-9a-f]+)"/g)) boundaries.push({ id: match[1], at });
    carry = text.slice(-40);
  }
  const full = Date.now() - started;
  return { path, status: response.status, started, ttfb, full, bytes, shellPending, boundaries };
}

function readsBetween(from, to) {
  if (!logFile) return [];
  const reads = [];
  for (const line of readFileSync(logFile, "utf8").split("\n")) {
    const match = /^perf (\d+) (\d+) (\S+) (.*)$/.exec(line.trim());
    if (!match) continue;
    const start = Number(match[1]);
    if (start < from - 5 || start > to) continue;
    reads.push({ at: start - from, ms: Number(match[2]), source: match[3], label: match[4] });
  }
  return reads.sort((a, b) => a.at - b.at);
}

/** Reads that started after every earlier read ended are "seq"; the rest overlap something ("par"). */
function withOrder(reads) {
  let busyUntil = -1;
  return reads.map((read) => {
    const order = read.at >= busyUntil ? "seq" : "par";
    busyUntil = Math.max(busyUntil, read.at + read.ms);
    return { ...read, order };
  });
}

const results = [];
for (const path of paths) {
  for (let n = 0; n < repeat; n++) {
    const result = await timeOne(path);
    await sleep(400); // let the server flush its log
    result.reads = withOrder(readsBetween(result.started, result.started + result.full));
    results.push(result);
    if (json) continue;
    const streamed = result.boundaries.map((b) => `S${b.id}@${b.at}`).join(" ");
    console.log(`\n${path}${repeat > 1 ? ` #${n + 1}` : ""}  status ${result.status}  ttfb ${result.ttfb} ms  full ${result.full} ms  ${Math.round(result.bytes / 1024)} kB  shell pending ${result.shellPending}`);
    if (streamed) console.log(`  streamed: ${streamed}`);
    for (const read of result.reads) {
      console.log(`  +${String(read.at).padStart(5)} ${String(read.ms).padStart(5)} ms  ${read.order}  ${read.source.padEnd(14)} ${read.label}`);
    }
  }
}
if (json) console.log(JSON.stringify(results, null, 2));
