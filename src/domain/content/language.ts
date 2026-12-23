/**
 * The language of a post or snap: Portuguese, English, Spanish, or "und" (undetermined: too short,
 * another script, another language, or a close mix). Pure and dependency-free: a vote of each
 * language's most frequent function words over the plain text, plus a few spelling marks
 * (ã, ç, -ção; ñ, ¿, -ción). Stored as `content.language` (ISO 639-1, or "und"; null = not derived
 * yet) by the mirror's mapper and the `languages` stream. Not used for ranking (docs/INGEST.md §10).
 *
 * Other Latin-script languages common on Hive (Italian, French, German, Polish) also vote, so their
 * posts become "und" instead of a wrong guess.
 *
 * Bilingual posts ("[ESP/ENG]", "[PT-BR/EN]": about a third of the Spanish and Portuguese posts in
 * our sample) get their Portuguese or Spanish part's language, not English: the English half is
 * almost always the translation, and a reader of pt or es can read the post.
 */

import { toPlainText } from "./content";

export const DETECTED_LANGUAGES = ["pt", "en", "es"] as const;
export type DetectedLanguage = (typeof DETECTED_LANGUAGES)[number];
export type ContentLanguage = DetectedLanguage | "und";

/** Languages that only vote, so a post in one of them is not taken for pt / es / en. */
type Competitor = "it" | "fr" | "de" | "pl";
type Candidate = DetectedLanguage | Competitor;

/** Function words, lower case. A word several languages share counts for each, divided among them. */
const WORDS: Record<Candidate, readonly string[]> = {
  pt: [
    "não", "que", "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas", "um", "uma", "para", "com", "por",
    "mais", "como", "mas", "foi", "ao", "ele", "ela", "seu", "sua", "isso", "este", "esta", "também", "já", "muito",
    "quando", "há", "pelo", "pela", "até", "eu", "você", "vocês", "são", "está", "estou", "ser", "ter", "tem", "meu",
    "minha", "onde", "porque", "então", "fazer", "aqui", "hoje", "sobre", "depois", "ainda", "nós", "eles", "essa",
    "esse", "entre", "só", "vai", "bem", "dia", "coisa", "pra", "né", "tudo", "nossa", "nosso", "e", "o", "os", "as",
    "à", "se", "ou", "quem", "agora", "sempre", "obrigado", "obrigada", "muita", "estão", "fiz", "fui",
  ],
  es: [
    "que", "de", "el", "la", "los", "las", "en", "un", "una", "por", "con", "para", "no", "es", "del", "al", "lo", "se",
    "como", "más", "pero", "sus", "su", "le", "ya", "este", "esta", "fue", "muy", "también", "hay", "cuando", "hasta",
    "desde", "donde", "porque", "yo", "mi", "nos", "sobre", "entre", "todo", "hoy", "ser", "tiene", "son", "está",
    "estoy", "hacer", "aquí", "ahora", "después", "eso", "esto", "así", "bien", "día", "gracias", "y", "ese", "esa",
    "cada", "mucho", "otro", "o", "me", "te", "les", "muchas", "algo", "siempre", "ella", "él", "pues", "sin", "tan",
  ],
  en: [
    "the", "and", "of", "to", "in", "is", "that", "it", "for", "was", "on", "with", "as", "this", "be", "at", "by",
    "are", "have", "from", "or", "not", "but", "what", "all", "were", "we", "when", "your", "can", "there", "an",
    "which", "their", "has", "would", "will", "my", "so", "if", "about", "out", "up", "they", "you", "i", "me", "just",
    "been", "more", "one", "our", "had", "do", "how", "some", "them", "like", "very", "these", "also", "today",
    "because", "its", "it's", "i'm", "don't", "here", "who", "get", "than", "then", "into",
  ],
  it: [
    "il", "di", "che", "e", "la", "per", "non", "una", "sono", "del", "della", "con", "mi", "ma", "anche", "questo",
    "come", "gli", "nel", "più", "ho", "alla", "delle", "dei", "nella", "questa", "molto", "essere", "ci", "lo",
  ],
  fr: [
    "le", "la", "les", "et", "des", "est", "pas", "pour", "dans", "une", "que", "qui", "sur", "avec", "je", "ce", "il",
    "au", "du", "nous", "vous", "mais", "ont", "très", "aussi", "être", "cette", "sont", "était", "ça",
  ],
  de: [
    "der", "die", "und", "das", "ist", "nicht", "ich", "zu", "den", "von", "mit", "sich", "auch", "ein", "eine", "es",
    "auf", "für", "dem", "im", "wir", "sie", "aber", "noch", "nach", "wie", "bei", "sind", "war", "habe",
  ],
  pl: [
    "nie", "się", "jest", "na", "w", "z", "i", "to", "że", "do", "jak", "ale", "co", "po", "tak", "od", "za", "dla",
    "już", "czy", "mnie", "jestem", "tylko", "przez", "był", "może", "bardzo", "tym", "są", "ich",
  ],
};

/** Spelling marks worth one function word each: they barely occur in the other languages. */
const MARKS: Partial<Record<Candidate, RegExp>> = {
  pt: /[ãõ]|ção|ções|ões\b|[a-z]lh[aeiou]|[a-z]nh[aeiou]/g,
  es: /ñ|[¿¡]|ción\b|ciones\b/g,
  de: /ß|[äöü]/g,
  pl: /[łśźżąęńć]/g,
};

const CANDIDATES = Object.keys(WORDS) as Candidate[];

/** Each word's vote per language: 1 divided by how many languages list it. */
const VOTES: ReadonlyMap<string, readonly [Candidate, number][]> = (() => {
  const owners = new Map<string, Candidate[]>();
  for (const language of CANDIDATES) for (const word of WORDS[language]) owners.set(word, [...(owners.get(word) ?? []), language]);
  return new Map([...owners].map(([word, languages]) => [word, languages.map((language) => [language, 1 / languages.length] as [Candidate, number])]));
})();

/** The thresholds of a decision. */
export const LANGUAGE_RULES = {
  /** Fewer letters than this say nothing (a one-line snap, an image post). */
  minLetters: 40,
  /** Fewer function-word hits than this for the winner: undetermined. */
  minHits: 4,
  /** At least this share of the words must be the winner's function words (real prose is 25–50 %). */
  minCoverage: 0.12,
  /** The winner's score must beat the runner-up by this factor. */
  minMargin: 1.4,
  /** A pt / es part scoring at least this share of the English part's: a bilingual post, in pt / es. */
  minBilingualShare: 0.3,
  /** Above this share of letters in another script (CJK, Hangul, Cyrillic …), undetermined. */
  maxOtherScript: 0.3,
  /** Text read at most (characters of plain text): enough to decide, bounded work on a huge post. */
  maxChars: 6_000,
} as const;

export interface LanguageVote {
  language: ContentLanguage;
  /** Scores per candidate, for tests and the accuracy report. */
  scores: Record<Candidate, number>;
}

/** The vote behind `detectLanguage`, on plain text. */
export function voteLanguage(plain: string): LanguageVote {
  const text = plain.slice(0, LANGUAGE_RULES.maxChars).toLowerCase();
  const scores = Object.fromEntries(CANDIDATES.map((language) => [language, 0])) as Record<Candidate, number>;
  const hits = Object.fromEntries(CANDIDATES.map((language) => [language, 0])) as Record<Candidate, number>;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const undetermined = { language: "und" as const, scores };
  if (letters < LANGUAGE_RULES.minLetters || (letters - latin) / letters > LANGUAGE_RULES.maxOtherScript) return undetermined;

  const words = text.match(/[\p{L}']+/gu) ?? [];
  for (const word of words) {
    for (const [language, vote] of VOTES.get(word) ?? []) {
      scores[language] += vote;
      hits[language] += 1;
    }
  }
  for (const [language, pattern] of Object.entries(MARKS) as [Candidate, RegExp][]) {
    const marks = text.match(pattern)?.length ?? 0;
    scores[language] += marks;
  }

  const ranked = (languages: readonly Candidate[]) => [...languages].sort((a, b) => scores[b] - scores[a]);
  const clear = (winner: Candidate, runnerUp: Candidate) =>
    hits[winner] >= LANGUAGE_RULES.minHits && scores[winner] >= LANGUAGE_RULES.minMargin * scores[runnerUp];
  const isDetected = (language: Candidate): language is DetectedLanguage => (DETECTED_LANGUAGES as readonly string[]).includes(language);

  // A clear pt / es part next to English (the English part may be longer): that language.
  const [local, localRunnerUp] = ranked(CANDIDATES.filter((language) => language !== "en"));
  const bilingual =
    scores[local] >= LANGUAGE_RULES.minBilingualShare * scores.en &&
    hits[local] / words.length >= LANGUAGE_RULES.minCoverage / 2 &&
    (hits[local] + hits.en) / words.length >= LANGUAGE_RULES.minCoverage;
  if (isDetected(local) && clear(local, localRunnerUp) && bilingual) {
    return { language: local, scores };
  }
  const [winner, runnerUp] = ranked(CANDIDATES);
  const decided = clear(winner, runnerUp) && hits[winner] / words.length >= LANGUAGE_RULES.minCoverage;
  return decided && isDetected(winner) ? { language: winner, scores } : undetermined;
}

/** The language of a post (title and markdown body) or snap (body only). */
export function detectLanguage(title: string, body: string): ContentLanguage {
  return voteLanguage(`${title} ${toPlainText(body)}`).language;
}
