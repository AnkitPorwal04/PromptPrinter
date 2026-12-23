import { describe, expect, it } from "vitest";
import { fuzzyScore, rankMatches } from "./fuzzy-match";

const matches = (query: string, text: string) => fuzzyScore(query, text) !== null;
const rank = (texts: string[], query: string) => rankMatches(texts, query, (text) => text);

describe("fuzzyScore: what matches", () => {
  it.each([
    ["prefix of the title", "prom", "Prompt for a letter"],
    ["prefix of a later word", "let", "Prompt for a letter"],
    ["part of a word", "ompt", "Prompt for a letter"],
    ["subsequence", "plnd", "Prompt for a landlord"],
    ["subsequence that goes on in the same word twice", "ltr", "Prompt for a letter"],
    ["missing letter", "promt", "Prompt"],
    ["wrong letter", "prompr", "Prompt"],
    ["wrong first letter", "orompt", "Prompt"],
    ["extra letter", "porompt", "Prompt"],
    ["two swapped letters", "porject", "Project"],
    ["typo in the first part of a compound", "ubresicht", "Übersichtsplan"],
    ["typo against a plural", "promt", "Drei Prompts"],
    ["typo in a later word", "promt", "Mein bester Prompt"],
    ["several words in any order", "letter prompt", "Prompt for a letter"],
    ["several words, one mistyped", "promt letter", "Prompt for a letter"],
    ["punctuation as typed", "(alt)", "Plan (alt)"],
  ])("%s", (_rule, query, text) => {
    expect(matches(query, text)).toBe(true);
  });

  // As good as the same spelling: tolerance for typos alone would find most of these too, but rank them last.
  it.each([
    ["case", "PROMPT", "prompt"],
    ["accent only in the text", "cafe", "Café"],
    ["accent only in the query", "café", "Cafe"],
    ["ue for ü", "uebersicht", "Übersicht"],
    ["u for ü", "ubersicht", "Übersicht"],
    ["ü for ue", "übersicht", "Uebersicht"],
    ["ü for u", "übersicht", "Ubersicht"],
    ["ü written as two characters", "u\u0308bersicht", "Uebersicht"],
    ["both spellings in one query", "fuer ubersicht", "Für die Übersicht"],
    ["ss for ß", "strasse", "Straße"],
    ["ß for ss", "straße", "Strasse"],
  ])("no difference: %s", (_rule, query, text) => {
    expect(fuzzyScore(query, text)).toBe(fuzzyScore("prompt", "Prompt"));
  });

  it.each([
    ["something else", "invoice", "Prompt for a letter"],
    ["one of several words is missing", "prompt invoice", "Prompt for a letter"],
    ["letters in the wrong order", "dnlp", "Prompt for a landlord"],
    ["letters picked from the middle of other words", "pett", "Prompt for a letter"],
    ["letter begins only an earlier word", "lpr", "Prompt letter"],
    ["two letters are no subsequence", "pl", "Prompt letter"],
    ["short word, one other letter", "plan", "Clan"],
    ["five letters, two mistakes", "prxxt", "Prompt"],
    ["eight letters, three mistakes", "settxxxs", "Settings"],
    ["a star is a star", "not*z", "Notiz"],
    ["a percent sign is a percent sign", "50%", "Rabatt 50 heute"],
  ])("no match: %s", (_rule, query, text) => {
    expect(matches(query, text)).toBe(false);
  });

  it.each([
    [4, "zeta", "zeto", false],
    [5, "zetas", "zetos", true],
    [7, "abcdefg", "abcdxxg", false],
    [8, "abcdefgh", "abcdxxgh", true],
  ])("with %i letters the allowed mistakes change", (_length, query, text, expected) => {
    expect(matches(query, text)).toBe(expected);
  });

  it("an empty query matches everything, without a rank", () => {
    expect(fuzzyScore("", "Prompt")).toBe(0);
    expect(fuzzyScore("   ", "")).toBe(0);
    expect(fuzzyScore("prompt", "")).toBeNull();
  });
});

describe("fuzzyScore: input nobody types", () => {
  it("finds literal text behind the part that is compared loosely, but no typo there", () => {
    const text = `${"wort ".repeat(60)}Prompt`;
    expect(matches("prompt", text)).toBe(true);
    expect(matches("promt", text)).toBe(false);
  });

  it("a word of 40 letters may hold typos, a longer one not", () => {
    expect(matches("a".repeat(39) + "x", "a".repeat(40))).toBe(true);
    expect(matches("a".repeat(40) + "x", "a".repeat(41))).toBe(false);
    expect(matches("a".repeat(41), "a".repeat(41))).toBe(true);
  });

  it("very long input ends at once", () => {
    const long = "abcdefghij ".repeat(20_000);
    const start = performance.now();
    expect(matches("abcdefghiq", long)).toBe(true);
    expect(matches(long, "abcdefghij")).toBe(true);
    expect(matches("q".repeat(200_000), long)).toBe(false);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it.each([
    ["Greek without accents", "αθηνα", "Αθήνα", true],
    ["Cyrillic", "привет", "Привет, мир", true],
    ["Cyrillic with a typo", "превет", "Привет, мир", true],
    ["Chinese", "提示", "我的提示词", true],
    ["Arabic", "مرحبا", "مرحبا بالعالم", true],
    ["Hindi vowel signs stay letters", "की", "कि", false],
    ["Japanese voicing marks stay letters", "か", "が", false],
    ["emoji", "🐬", "Finn 🐬", true],
    ["half a surrogate pair", "\ud83d", "Finn", false],
    ["only a combining mark", "\u0301", "Finn", true],
  ])("%s", (_name, query, text, expected) => {
    expect(matches(query, text)).toBe(expected);
  });
});

describe("rankMatches", () => {
  const byRank = ["Mein Prompt", "Prompts", "Autoprompt", "Pro Rom Pt", "Pronpt"];

  it("exact word, prefix, inside a word, subsequence, typo", () => {
    expect(rank([...byRank].reverse(), "prompt")).toEqual(byRank);
    const scores = byRank.map((text) => fuzzyScore("prompt", text)!);
    expect(new Set(scores).size).toBe(byRank.length);
  });

  it("takes the best place at which a word stands", () => {
    expect(rank(["Prompts", "Autoprompt und Prompt"], "prompt")).toEqual(["Autoprompt und Prompt", "Prompts"]);
  });

  it("the weakest word of the query decides", () => {
    const texts = ["Prompt Brxef", "Prompts Briefe"];
    expect(rank(texts, "prompt brief")).toEqual(["Prompts Briefe", "Prompt Brxef"]);
    expect(rank(texts, "brief prompt")).toEqual(["Prompts Briefe", "Prompt Brxef"]);
  });

  it("keeps the order of equal matches, and all of it without a query", () => {
    const texts = ["Prompt c", "Prompts", "Prompt a", "Zeta", "Prompt b"];
    expect(rank(texts, "prompt")).toEqual(["Prompt c", "Prompt a", "Prompt b", "Prompts"]);
    expect(rank(texts, " ")).toEqual(texts);
  });
});
