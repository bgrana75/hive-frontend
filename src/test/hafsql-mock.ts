import { vi } from "vitest";

/**
 * A stand-in for `@/server/hafsql` in DAL tests: `query` is the test's mock, and the fallback rule
 * is the real one (`createFallbackReader`, src/server/hafsql/fallback.ts) with the real error
 * classes, so a test drives "HafSQL down" by making `query` throw one of them.
 *
 * ```ts
 * vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
 * ```
 * Pass `{ forced: true }` to test the forced-fallback mode.
 */
export async function hafsqlMock(query: (...args: never[]) => unknown, { forced = false }: { forced?: boolean } = {}) {
  const fallback = await vi.importActual<typeof import("@/server/hafsql/fallback")>("@/server/hafsql/fallback");
  const errors = await vi.importActual<typeof import("@/server/hafsql/errors")>("@/server/hafsql/errors");
  const reader = fallback.createFallbackReader({ forced, log: { info: () => undefined, error: () => undefined } });
  return {
    ...errors,
    FALLBACK_BUDGET_MS: fallback.FALLBACK_BUDGET_MS,
    hafsql: { query },
    fallbackReader: reader,
    readWithFallback: reader.read,
  };
}
