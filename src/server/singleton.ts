import "server-only";

const store = globalThis as typeof globalThis & { __gatewaySingletons?: Map<string, unknown> };

/**
 * One instance per server process for a gateway's pool or client, created on first use.
 *
 * Kept on `globalThis` rather than in a module variable because Next.js re-evaluates modules on
 * every hot reload in development, which would open a new pool each time and leak connections.
 */
export function singleton<T>(key: string, create: () => T): T {
  store.__gatewaySingletons ??= new Map();
  if (!store.__gatewaySingletons.has(key)) store.__gatewaySingletons.set(key, create());
  return store.__gatewaySingletons.get(key) as T;
}
