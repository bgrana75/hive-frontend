/**
 * What the browser build gets for `postcss` (next.config.ts `resolveAlias`): sanitize-html imports it
 * only to parse `style` attributes, which the content renderer never allows (`parseStyleAttributes:
 * false`), so it is never called. It throws if it ever is.
 */
export function parse(): never {
  throw new Error("postcss is not available in the browser build");
}
