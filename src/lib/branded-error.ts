/**
 * Makes `instanceof` work for an error class across bundles of the same process.
 *
 * Gateway clients are process singletons on `globalThis` (src/server/singleton.ts), and the app and
 * the request proxy are separate bundles: whichever builds a client first throws ITS copy of an
 * error class, and a plain `instanceof` in the other bundle is false (seen with HiveRpcError: an
 * unknown post looked like a node failure). A brand registered with `Symbol.for` is the same in
 * every bundle, so `instanceof` checks the brand instead of the class identity.
 */
export function brandErrorClass(errorClass: abstract new (...args: never[]) => Error, name: string): void {
  const brand = Symbol.for(`hivebr.error.${name}`);
  Object.defineProperty(errorClass.prototype, brand, { value: true });
  Object.defineProperty(errorClass, Symbol.hasInstance, {
    value: (value: unknown) => typeof value === "object" && value !== null && brand in value,
  });
}
