import "server-only";

import { lookup, reverse } from "node:dns/promises";

import { CRAWLER_VERIFICATION, createCrawlerVerifier, type CrawlerVerifier, type DnsLookups } from "@/domain/seo/crawlers";
import { singleton } from "@/server/singleton";

/** Rejects after `ms`, so one slow resolver never holds a verification. */
const within = <T>(work: Promise<T>, ms: number): Promise<T> =>
  Promise.race([work, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("dns timeout")), ms).unref())]);

const systemDns: DnsLookups = {
  reverse: (ip) => within(reverse(ip), CRAWLER_VERIFICATION.lookupTimeoutMs),
  forward: async (host) => (await within(lookup(host, { all: true }), CRAWLER_VERIFICATION.lookupTimeoutMs)).map(({ address }) => address),
};

/** The process's one verifier (docs/SEO.md "Who gets what"), over the system resolver. */
export const crawlerVerifier: CrawlerVerifier = singleton("crawler-verifier", () => createCrawlerVerifier(systemDns));
