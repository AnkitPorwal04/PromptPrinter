/**
 * Search over short titles that forgives typing mistakes. Case, accents and umlauts are ignored ("ü" equals "u" and "ue"). Every
 * word of the query has to match somewhere in the text, the weakest of them decides the rank.
 */

const RANK = { exactWord: 5, prefix: 4, substring: 3, subsequence: 2, typo: 1, none: 0 } as const;

/** Only this much of a text is compared loosely. The literal search always reads all of it. */
const MAX_LOOSE_CHARS = 200;
/** Shorter words would loosely match almost everything. Punctuation is meant literally: it never matches loosely. */
const LOOSE_WORD = /^[\p{L}\p{N}\p{M}]{3,40}$/u;
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const BETWEEN_WORDS = /[^\p{L}\p{N}\p{M}]+/u;

const GERMAN: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue" };

/** Only the marks of European scripts go: in Hindi or Japanese a combining mark makes a different letter. */
const withoutAccents = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replaceAll("ß", "ss");

/** Both ways to write an umlaut, "ubersicht" and "uebersicht". Both have the same number of words. */
function spellings(text: string): [string, string] {
  const lower = text.normalize("NFC").toLowerCase();
  return [withoutAccents(lower), withoutAccents(lower.replace(/[äöü]/g, (letter) => GERMAN[letter]))];
}

/** Where `word` stands in the text letter by letter: as a whole word, at the start of one, or inside. */
function literalRank(word: string, text: string): number {
  let best: number = RANK.none;
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const starts = !WORD_CHAR.test(text[at - 1] ?? "");
    const ends = !WORD_CHAR.test(text[at + word.length] ?? "");
    if (starts && ends) return RANK.exactWord;
    best = Math.max(best, starts ? RANK.prefix : RANK.substring);
  }
  return best;
}

/**
 * Whether the letters appear in this order ("plnd" in "prompt for a landlord"). Each letter stands further on in the same word or
 * begins a later one; letters picked from anywhere would match nearly every long title.
 */
function isSubsequence(letters: string, words: string[]): boolean {
  // Per word the earliest position at which the letters so far can end, -1 for none.
  let ends: number[] = words.map((word) => (word[0] === letters[0] ? 0 : -1));
  for (const letter of letters.slice(1)) {
    let reachedEarlier = false;
    ends = words.map((word, i) => {
      const begins = reachedEarlier && word[0] === letter;
      reachedEarlier ||= ends[i] !== -1;
      if (begins) return 0;
      return ends[i] === -1 ? -1 : word.indexOf(letter, ends[i] + 1);
    });
  }
  return ends.some((end) => end !== -1);
}

/** Longer words may hold more mistakes, short ones none: one other letter already makes them a different word. */
function allowedTypos(word: string): number {
  if (word.length < 5) return 0;
  return word.length < 8 ? 1 : 2;
}

/**
 * Levenshtein distance from `typed` to the closest beginning of `word`, so a compound or plural is found by its first part. Two
 * swapped neighbours ("porject") count as one mistake, not two.
 */
function typoDistance(typed: string, word: string): number {
  let row = Array.from({ length: word.length + 1 }, (_, i) => i);
  let rowBefore = row;
  for (let i = 0; i < typed.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < word.length; j++) {
      const swapped = i > 0 && j > 0 && typed[i] === word[j - 1] && typed[i - 1] === word[j];
      next.push(
        Math.min(row[j] + (typed[i] === word[j] ? 0 : 1), row[j + 1] + 1, next[j] + 1, swapped ? rowBefore[j - 1] + 1 : Infinity)
      );
    }
    rowBefore = row;
    row = next;
  }
  return Math.min(...row);
}

function looseRank(word: string, text: string): number {
  if (!LOOSE_WORD.test(word)) return RANK.none;
  const words = text.slice(0, MAX_LOOSE_CHARS).split(BETWEEN_WORDS).filter(Boolean);
  if (isSubsequence(word, words)) return RANK.subsequence;
  const allowed = allowedTypos(word);
  return allowed > 0 && words.some((candidate) => typoDistance(word, candidate) <= allowed) ? RANK.typo : RANK.none;
}

function wordRank(wordSpellings: string[], textSpellings: string[]): number {
  const best = (rank: (word: string, text: string) => number) =>
    Math.max(...wordSpellings.flatMap((word) => textSpellings.map((text) => rank(word, text))));
  return best(literalRank) || best(looseRank);
}

function matcher(query: string): (text: string) => number | null {
  const [plain, german] = spellings(query).map((spelling) => spelling.split(/\s+/).filter(Boolean));
  const words = plain.map((word, i) => [...new Set([word, german[i]])]);
  return (text) => {
    if (words.length === 0) return 0;
    const texts = [...new Set(spellings(text))];
    let weakest: number = RANK.exactWord;
    for (const word of words) {
      weakest = Math.min(weakest, wordRank(word, texts));
      if (weakest === RANK.none) return null;
    }
    return weakest;
  };
}

/** How well `text` matches, higher is better, `null` for no match. An empty query matches everything with 0. */
export function fuzzyScore(query: string, text: string): number | null {
  return matcher(query)(text);
}

/** The matching items, best first. Equal matches keep their order, and an empty query changes nothing. */
export function rankMatches<T>(items: T[], query: string, textOf: (item: T) => string): T[] {
  const match = matcher(query);
  return items
    .map((item) => ({ item, score: match(textOf(item)) }))
    .filter((entry): entry is { item: T; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}
