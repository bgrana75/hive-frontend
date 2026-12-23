import type { Locale } from "./locales";
import { DEFAULT_LOCALE } from "./locales";

/** A messages tree: namespaces of keys, as in `messages/en.json`. */
export interface MessageTree {
  [key: string]: string | MessageTree;
}

const isTree = (value: unknown): value is MessageTree => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `messages` with every key it lacks taken from `fallback` (English), recursively. The runtime
 * guard behind the parity test (`messages/messages.test.ts`): a key missing from a translation
 * shows its English text, never the raw key.
 */
export function withFallback(messages: MessageTree, fallback: MessageTree): MessageTree {
  const merged: MessageTree = { ...fallback };
  for (const [key, value] of Object.entries(messages)) {
    const base = fallback[key];
    if (isTree(value) && isTree(base)) merged[key] = withFallback(value, base);
    else if (typeof value === "string" && typeof base !== "object") merged[key] = value;
  }
  return merged;
}

async function readMessages(locale: Locale): Promise<MessageTree> {
  return (await import(`../../messages/${locale}.json`)).default as MessageTree;
}

/** The messages of `locale`, completed from English. */
export async function loadMessages(locale: Locale): Promise<MessageTree> {
  const english = await readMessages(DEFAULT_LOCALE);
  return locale === DEFAULT_LOCALE ? english : withFallback(await readMessages(locale), english);
}
