import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { flatMessages, messageShape } from "./message-shape";
import { DEFAULT_LOCALE, LOCALES } from "./locales";
import { withFallback, type MessageTree } from "./messages";

/**
 * The guard on translations (docs/I18N.md §5): every key of the English messages exists in every
 * other locale's file, nothing else does, and each message keeps English's shape: the same
 * placeholders, the same plural and select options, the same rich-text tags. `{siteName}` and the
 * other placeholders are never translated. Fails on the first locale with a gap, naming every key.
 */

const load = (locale: string): MessageTree => JSON.parse(readFileSync(join(process.cwd(), "messages", `${locale}.json`), "utf8")) as MessageTree;
const english = flatMessages(load(DEFAULT_LOCALE));

describe.each(LOCALES.filter((locale) => locale !== DEFAULT_LOCALE))("messages/%s.json", (locale) => {
  const translated = flatMessages(load(locale));

  it("has every English key, and no other", () => {
    expect([...english.keys()].filter((key) => !translated.has(key)), "missing keys").toEqual([]);
    expect([...translated.keys()].filter((key) => !english.has(key)), "keys English does not have").toEqual([]);
  });

  it("keeps every message's placeholders, plural and select options and tags", () => {
    const mismatched = [...english].flatMap(([key, message]) => {
      const other = translated.get(key);
      if (other === undefined) return [];
      const want = messageShape(message);
      const got = messageShape(other);
      return JSON.stringify(want) === JSON.stringify(got) ? [] : [`${key}: ${JSON.stringify(want)} ≠ ${JSON.stringify(got)}`];
    });
    expect(mismatched).toEqual([]);
  });

  it("translates: no message left empty", () => {
    expect([...translated].filter(([, message]) => message.trim() === "").map(([key]) => key)).toEqual([]);
  });
});

describe("messageShape", () => {
  it("reads placeholders, plurals, selects and tags, not words", () => {
    expect(messageShape("{count, plural, one {# post by <strong>{name}</strong>} other {# posts}} in {kind, select, post {a post} other {a snap}}")).toEqual({
      arguments: ["count:plural[one,other]", "kind:select[other,post]", "name"],
      tags: ["strong"],
    });
    expect(messageShape("It''s '{literal}' and {n, number}")).toEqual({ arguments: ["n:number"], tags: [] });
    expect(messageShape("%s · {siteName}")).toEqual({ arguments: ["siteName"], tags: [] });
  });
});

describe("withFallback", () => {
  it("fills every key a translation lacks from English, keeping what it has", () => {
    const en = { A: { x: "X", y: "Y" }, B: { z: "Z" } };
    expect(withFallback({ A: { x: "Xis" } }, en)).toEqual({ A: { x: "Xis", y: "Y" }, B: { z: "Z" } });
    // A key with the wrong kind (text where English has a namespace) cannot break the tree.
    expect(withFallback({ B: "oops" } as MessageTree, en)).toEqual(en);
  });
});
