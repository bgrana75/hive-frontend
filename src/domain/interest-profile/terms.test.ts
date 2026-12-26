import { describe, expect, it } from "vitest";

import { isTermWord, TERMS, termAffinities, termShares, topPostTerms, type PostLexeme } from "./terms";

/** Words of a post as the stream reads them: (word, count, in title, docs out of `total`). */
const total = 10_000;
const lex = (word: string, count = 1, docs: number | null = 50, inTitle = false): PostLexeme => ({ word, count, inTitle, docs });

describe("isTermWord", () => {
  it("drops stop words in English, Portuguese and Spanish, numbers and short words", () => {
    for (const word of ["the", "about", "nao", "voce", "tambem", "porque", "para", "tambien", "gracias", "123", "2026", "ab", "x1y"]) {
      expect(isTermWord(word)).toBe(false);
    }
    for (const word of ["japan", "kyoto", "linux", "viagem", "receita", "futbol", "selfhosting"]) expect(isTermWord(word)).toBe(true);
  });
});

describe("topPostTerms: a post's distinctive words", () => {
  it("ranks by tf-idf, with the title counting double, and keeps TERMS.perPost words", () => {
    const words = Array.from({ length: 20 }, (_, index) => lex(`word${String.fromCharCode(97 + index)}`, 1, 100 + index * 10));
    const terms = topPostTerms([...words, lex("kyoto", 1, 20, true), lex("japan", 4, 60)], total);
    expect(terms).toHaveLength(TERMS.perPost);
    expect(terms.slice(0, 2)).toEqual(["kyoto", "japan"]);
  });

  it("drops generic words (in more than TERMS.maxDocShare of posts) and noise (under TERMS.minDocs)", () => {
    const terms = topPostTerms([lex("everyday", 5, total * 0.2), lex("typoo", 3, 2), lex("unknownword", 3, null), lex("ramen", 1, 30)], total);
    expect(terms).toEqual(["ramen"]);
  });

  it("drops app footers and boilerplate in an English post ('Posted using Ecency')", () => {
    const body = [lex("posted", 1, 40), lex("using", 1, 40), lex("ecency", 1, 40), lex("inleo", 1, 30), lex("upvote", 2, 30), lex("tokyo", 2, 40), lex("sushi", 1, 25)];
    expect(topPostTerms(body, total)).toEqual(["tokyo", "sushi"]);
  });

  it("drops footers and stop words in a Portuguese post", () => {
    const body = [lex("voce", 6, 40), lex("muito", 4, 40), lex("obrigado", 1, 40), lex("peakd", 1, 40), lex("viagem", 2, 20), lex("lisboa", 1, 15)];
    expect(topPostTerms(body, total)).toEqual(["viagem", "lisboa"]);
  });

  it("drops footers and stop words in a Spanish post", () => {
    const body = [lex("gracias", 2, 40), lex("saludos", 1, 40), lex("tambien", 3, 40), lex("discord", 1, 40), lex("receta", 3, 30), lex("arepas", 2, 10)];
    expect(topPostTerms(body, total)).toEqual(["receta", "arepas"]);
  });
});

describe("termAffinities", () => {
  it("shares one post's points across its words (summing to the post's value), best first", () => {
    const shares = termShares(["a1", "kyoto", "japan", "temple"]);
    expect([...shares.keys()]).toEqual(["kyoto", "japan", "temple"]);
    expect([...shares.values()].reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 10);
  });

  it("keeps a word only from posts by TERMS.minAuthors authors, so one author's signature never enters", () => {
    const posts = [
      { author: "alice", value: 3, terms: ["alicesignature", "japan"] },
      { author: "alice", value: 3, terms: ["alicesignature", "kyoto"] },
      { author: "bob", value: 3, terms: ["japan", "osaka"] },
    ];
    expect([...termAffinities(posts).keys()]).toEqual(["japan"]);
  });

  it("does not let one long post dominate: its words share one post's worth", () => {
    const long = { author: "alice", value: 3, terms: Array.from({ length: 30 }, (_, index) => `topic${String.fromCharCode(97 + index % 26)}${index >= 26 ? "z" : ""}`) };
    const short = { author: "bob", value: 3, terms: ["topica"] };
    const map = termAffinities([long, short]);
    expect(map.get("topica")).toBeLessThanOrEqual(3 + 3);
    expect([...map.values()].reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(6 + 1e-9);
  });
});
