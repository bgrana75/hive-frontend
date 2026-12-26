/**
 * Terms: "what kind of tech or travel" (docs/RECOMMENDER.md "Terms"). A post's most distinctive
 * words, by tf-idf over its `content.search_vector` (the `simple` config: lower case, accents folded
 * by `search_fold`, no stemming) against how many recent public posts contain each word
 * (`term_frequency`). The ingest's `terms` stream stores each recent post's top words
 * (`content_term`); the interest profile learns words from the posts a reader responded to, and For
 * you matches them against candidates' words in memory. Pure; runs anywhere.
 *
 * Guards, each a named constant below:
 * - stop words in English, Portuguese and Spanish (folded, as the vector stores them), greetings and
 *   season words, and words that are not words (numbers, one or two letters, mixed digits);
 * - app footers and Hive boilerplate ("posted using …", front-end and app names);
 * - generic words: in more than TERMS.maxDocShare of recent posts (this also catches stop words of
 *   any other language and footers every app adds);
 * - noise: in fewer than TERMS.minDocs recent posts (typos, one author's private words);
 * - one long post: a post's words share its signal points (they sum to one post's worth), and only
 *   its TERMS.perPost best count;
 * - one author's signature: a word enters the profile only when it came from posts by at least
 *   TERMS.minAuthors different authors.
 */

export const TERMS = {
  /** Words stored per post (`content_term`), best first. */
  perPost: 10,
  /** Words kept in a profile, strongest first: bounds the row and the match. */
  maxTerms: 60,
  /** A word in fewer recent posts than this is noise (typo, a private name). */
  minDocs: 3,
  /**
   * A word in more than this share of recent posts is generic. Measured 2026-12-25 on 7,159 public
   * posts of 7 days: "travel" 5.2 %, "japan" 0.6 %, "linux" 0.7 %, "crypto" 5.0 % stay; "photography"
   * 15 %, "ecency" 14 %, "using" 17 %, "posted" 11 %, "hive" 33 % go (tags and communities carry the
   * broad topics already).
   */
  maxDocShare: 0.06,
  /** Shortest word kept (the folded lexeme's length). */
  minLength: 3,
  /** A word in the title counts this many times more than one in the body. */
  titleBoost: 2,
  /** A profile word must come from posts by at least this many authors (signatures, one author's habits). */
  minAuthors: 2,
  /** Posts whose words the stream computes per pass, newest first. */
  postsPerPass: 400,
  /** Posts younger than this get words (the mirror keeps 30 days; older evidence adds tags only). */
  windowDays: 30,
  /** The document frequencies are recounted at most this often, over the last `dfWindowDays`. */
  dfMaxAgeHours: 24,
  dfWindowDays: 30,
} as const;

/** The row of `term_frequency` holding the number of documents counted (never a lexeme). */
export const TERM_TOTAL_KEY = "*";

// prettier-ignore
const STOP_WORDS_EN = ["the","and","for","that","this","with","you","are","was","have","but","not","all","can","one","out","about","what","from","they","will","would","there","their","been","has","had","were","when","which","who","them","then","than","more","some","just","like","into","your","our","also","its","his","her","she","him","get","got","very","much","really","only","even","still","here","how","why","where","because","these","those","other","after","before","over","such","each","most","many","any","both","being","does","did","doing","could","should","may","might","must","shall","own","same","too","now","well","back","make","made","know","see","way","day","time","good","new","first","last","long","great","little","lot","lots","thing","things","think","going","want","need","use","used","using","let","say","said","yes","yet","off","per","via","etc","don","didn","doesn","isn","wasn","aren","won","can","cannot","ive","im","youre","thats","it","its","ill","let","also","today","everyone","thank","thanks","hello","friends","guys","post","posts","share","sharing","read","reading"];
// prettier-ignore
const STOP_WORDS_PT = ["que","para","com","nao","uma","por","mais","como","mas","foi","ele","ela","das","dos","nos","nas","isso","esta","este","essa","esse","seu","sua","seus","suas","meu","minha","meus","minhas","tem","ser","ter","sao","estao","estava","muito","muita","muitos","tambem","ainda","quando","onde","porque","pois","entao","assim","sobre","entre","depois","antes","ate","sem","pela","pelo","pelas","pelos","num","numa","voce","voces","nos","eles","elas","aqui","ali","hoje","dia","bem","sim","agora","sempre","coisa","coisas","fazer","feito","vai","vou","tudo","todo","toda","todos","todas","outro","outra","outros","outras","mesmo","mesma","cada","qual","quais","quem","era","eram","fui","seja","sendo","pode","podem","posso","obrigado","obrigada","ola","pessoal","amigos","post","algum","alguma","alguns","algumas","nada","nenhum","nenhuma","apenas","talvez","coisa","gente","tipo","bom","boa"];
// prettier-ignore
const STOP_WORDS_ES = ["que","para","con","los","las","una","uno","unos","unas","por","mas","como","pero","fue","del","ese","esa","eso","esto","este","esta","estos","estas","esos","esas","sus","mis","tus","tiene","tienen","tener","ser","son","estar","estaba","estan","muy","mucho","mucha","muchos","muchas","tambien","cuando","donde","porque","pues","entonces","asi","sobre","entre","despues","antes","hasta","sin","nos","ellos","ellas","usted","ustedes","aqui","alli","hoy","dia","bien","ahora","siempre","cosa","cosas","hacer","hecho","todo","toda","todos","todas","otro","otra","otros","otras","mismo","misma","cada","cual","cuales","quien","era","eran","sea","siendo","puede","pueden","puedo","gracias","hola","amigos","saludos","les","muy","algo","algunos","algunas","yo","porque","solo","hay","ya","desde","durante"];
/**
 * Greetings and season words: generic, and in a holiday week too frequent in one week yet under the
 * 30-day generic line (measured 2026-12-25: "merry" became the owner's top word from greeting posts).
 */
// prettier-ignore
const GREETINGS = ["merry","christmas","xmas","navidad","natal","feliz","felices","felicidades","happy","holiday","holidays","season","seasons","greetings","wishes","wishing","newyear","year","years","ano","anos","nuevo","novo","prospero","blessed","blessings","bendiciones"];
/** Hive boilerplate and app footers ("Posted using …", "Posted with …", front-ends, tip bots). */
// prettier-ignore
const BOILERPLATE = ["posted","using","via","ecency","peakd","inleo","leofinance","hiveblog","hive","blog","3speak","threespeak","waivio","liketu","actifit","splintertalk","neoxian","neoxiancity","dbuzz","vimm","stemgeeks","proofofbrain","hivebr","hivebrapp","upvote","upvoted","upvotes","reblog","reblogged","curation","curated","curator","witness","vote","votes","voting","follow","follower","followers","comment","comments","discord","twitter","instagram","facebook","youtube","telegram","https","http","www","com","html","png","jpg","jpeg","gif","webp","img","image","images","source","sources","photo","photos","click","link","links","hbd","hp","hive","pob","leo","beneficiary","beneficiaries","payout","rewards","reward","contest","contests","results","winner","winners","eligible","entry","entries","views","shares","tonight","week","weekly","daily","report","update"];

/** Every word that never counts as a term: the three languages' stop words and Hive boilerplate. */
export const IGNORED_WORDS: ReadonlySet<string> = new Set([...STOP_WORDS_EN, ...STOP_WORDS_PT, ...STOP_WORDS_ES, ...GREETINGS, ...BOILERPLATE]);

const WORD = /^\p{L}+$/u;

/** Whether a lexeme may be a term: letters only, long enough, not a stop word or boilerplate. */
export const isTermWord = (word: string): boolean => word.length >= TERMS.minLength && WORD.test(word) && !IGNORED_WORDS.has(word);

/** One lexeme of a post's vector with how many recent posts contain it. */
export interface PostLexeme {
  word: string;
  /** Positions in the post (term frequency). */
  count: number;
  /** In the title (weight A). */
  inTitle: boolean;
  /** Recent public posts containing it; null when it is in fewer than TERMS.minDocs (not counted). */
  docs: number | null;
}

/**
 * A post's best TERMS.perPost words, best first, by tf-idf: (1 + ln count) × title boost ×
 * ln(total ÷ docs). Words that are not words, ignored, too rare or too common are left out.
 */
export function topPostTerms(lexemes: readonly PostLexeme[], totalDocs: number): string[] {
  if (totalDocs <= 0) return [];
  return lexemes
    .flatMap(({ word, count, inTitle, docs }) => {
      if (docs === null || docs < TERMS.minDocs || docs / totalDocs > TERMS.maxDocShare || !isTermWord(word)) return [];
      const score = (1 + Math.log(Math.max(1, count))) * (inTitle ? TERMS.titleBoost : 1) * Math.log(totalDocs / docs);
      return score > 0 ? [{ word, score }] : [];
    })
    .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word))
    .slice(0, TERMS.perPost)
    .map(({ word }) => word);
}

/**
 * How a post's stored words share its signal: best first, in proportion perPost, perPost − 1, … 1,
 * summing to 1, so a post is worth one post's points however many words it has.
 */
export function termShares(terms: readonly string[]): Map<string, number> {
  const words = terms.filter(isTermWord).slice(0, TERMS.perPost);
  const total = (words.length * (words.length + 1)) / 2;
  return new Map(words.map((word, index) => [word, (words.length - index) / total]));
}

/** A reader's term affinities from posts with known words: value (already decayed) and author per post. */
export function termAffinities(posts: readonly { author: string; value: number; terms: readonly string[] }[]): Map<string, number> {
  const values = new Map<string, number>();
  const authors = new Map<string, Set<string>>();
  for (const { author, value, terms } of posts) {
    if (value <= 0) continue;
    for (const [word, share] of termShares(terms)) {
      values.set(word, (values.get(word) ?? 0) + value * share);
      const seen = authors.get(word) ?? new Set<string>();
      seen.add(author);
      authors.set(word, seen);
    }
  }
  return new Map(
    [...values.entries()]
      .filter(([word]) => (authors.get(word)?.size ?? 0) >= TERMS.minAuthors)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, TERMS.maxTerms),
  );
}
