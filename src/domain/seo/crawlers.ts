/**
 * Search engines we serve server-rendered pages to (docs/SEO.md "Who gets what"): the user agent
 * names one, and the client's IP proves it by reverse DNS (a host under the engine's own domain) and
 * forward DNS (that host resolves back to the IP), as each engine documents. Pure: the rules and the
 * memo; the DNS lookups are src/server/crawler-dns.ts.
 */

export interface SearchEngine {
  name: string;
  /** Matched against the User-Agent header. */
  agent: RegExp;
  /** The reverse-DNS host must end with one of these (a leading dot: a subdomain of it). */
  hosts: readonly string[];
}

/** The engines and their documented verification domains, checked 2027-01-01. */
export const SEARCH_ENGINES: readonly SearchEngine[] = [
  { name: "google", agent: /Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google/i, hosts: [".googlebot.com", ".google.com", ".googleusercontent.com"] },
  { name: "bing", agent: /bingbot|BingPreview|msnbot/i, hosts: [".search.msn.com"] },
  { name: "apple", agent: /Applebot/i, hosts: [".applebot.apple.com"] },
  { name: "yandex", agent: /YandexBot|YandexImages|YandexMobileBot/i, hosts: [".yandex.ru", ".yandex.net", ".yandex.com"] },
  { name: "baidu", agent: /Baiduspider/i, hosts: [".baidu.com", ".baidu.jp"] },
];

/** The engine a User-Agent claims to be, or null. A claim alone proves nothing. */
export const claimedEngineOf = (userAgent: string | null): SearchEngine | null =>
  userAgent ? (SEARCH_ENGINES.find(({ agent }) => agent.test(userAgent)) ?? null) : null;

/** Whether a reverse-DNS host belongs to the engine. */
export const hostBelongsTo = (host: string, engine: SearchEngine): boolean => {
  const name = host.toLowerCase().replace(/\.$/, "");
  return engine.hosts.some((suffix) => name.endsWith(suffix));
};

export interface CrawlerVerificationLimits {
  ttlMs: number;
  maxEntries: number;
  waitMs: number;
  lookupTimeoutMs: number;
}

export const CRAWLER_VERIFICATION: CrawlerVerificationLimits = {
  /** A verdict per IP is kept this long. */
  ttlMs: 24 * 3_600_000,
  /** IPs remembered at most; the oldest go first. */
  maxEntries: 10_000,
  /** A page load waits at most this long for a first verification; it goes on in the background. */
  waitMs: 400,
  /** Each DNS lookup gives up after this. */
  lookupTimeoutMs: 2_000,
};

export interface DnsLookups {
  /** Host names for an IP (PTR). */
  reverse(ip: string): Promise<string[]>;
  /** Addresses for a host (A and AAAA). */
  forward(host: string): Promise<string[]>;
}

export interface CrawlerVerifier {
  /** Whether the request comes from a verified search engine: true, false, or null while the first lookup runs past `waitMs`. */
  verify(ip: string, userAgent: string | null): Promise<boolean>;
  size(): number;
}

/**
 * Verifies once per IP and engine, remembers the verdict for `ttlMs` (bounded), shares a lookup in
 * flight, and never waits more than `waitMs` for one (the request is then treated as unverified;
 * the verdict is ready for the next). A failed lookup counts as not verified.
 */
export function createCrawlerVerifier(dns: DnsLookups, { now = Date.now, limits = CRAWLER_VERIFICATION }: { now?: () => number; limits?: CrawlerVerificationLimits } = {}): CrawlerVerifier {
  const verdicts = new Map<string, { verified: boolean; until: number }>();
  const running = new Map<string, Promise<boolean>>();

  const lookup = async (ip: string, engine: SearchEngine): Promise<boolean> => {
    const hosts = (await dns.reverse(ip)).filter((host) => hostBelongsTo(host, engine));
    for (const host of hosts) if ((await dns.forward(host)).includes(ip)) return true;
    return false;
  };

  return {
    async verify(ip, userAgent) {
      const engine = claimedEngineOf(userAgent);
      if (!engine || ip === "unknown") return false;
      const key = `${engine.name} ${ip}`;
      const known = verdicts.get(key);
      if (known && known.until > now()) return known.verified;
      let pending = running.get(key);
      if (!pending) {
        pending = lookup(ip, engine)
          .catch(() => false)
          .then((verified) => {
            verdicts.delete(key);
            verdicts.set(key, { verified, until: now() + limits.ttlMs });
            while (verdicts.size > limits.maxEntries) verdicts.delete(verdicts.keys().next().value as string);
            return verified;
          })
          .finally(() => running.delete(key));
        running.set(key, pending);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), limits.waitMs);
      });
      try {
        return await Promise.race([pending, late]);
      } finally {
        clearTimeout(timer);
      }
    },
    size: () => verdicts.size,
  };
}
