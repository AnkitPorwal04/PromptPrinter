import { describe, expect, it } from "vitest";
import { cutText, storableText } from "@/shared/lib/storable-text";

// Boundary values around the cut: the emoji (two UTF-16 units) ends before it, straddles it and starts after it.
describe("cutText", () => {
  it.each([
    ["empty", "", 5, ""],
    ["one below the limit", "abcd", 5, "abcd"],
    ["at the limit", "abcde", 5, "abcde"],
    ["one above the limit", "abcdef", 5, "abcde"],
    ["emoji ends at the limit", "abc🚀x", 5, "abc🚀"],
    ["emoji straddles the limit", "abcd🚀", 5, "abcd"],
    ["emoji starts after the limit", "abcde🚀", 5, "abcde"],
    ["limit zero", "abc", 0, ""],
    ["negative limit", "abc", -1, ""],
  ])("%s", (_case, text, max, expected) => {
    expect(cutText(text, max)).toBe(expected);
  });
});

// Equivalence classes of what Postgres refuses in text and jsonb, and what it takes.
describe("storableText", () => {
  it.each([
    ["ordinary text", "Grüezi, Zoë", "Grüezi, Zoë"],
    ["whole emoji", "a🚀b", "a🚀b"],
    ["line breaks and tabs", "a\r\n\tb", "a\r\n\tb"],
    ["null character", "a\u0000b", "ab"],
    ["high half alone", "a\ud83d", "a"],
    ["low half alone", "\ude80b", "b"],
    ["halves in the wrong order", "\ude80\ud83d", ""],
    ["high half before a whole emoji", "\ud83d🚀", "🚀"],
  ])("%s", (_case, text, expected) => {
    const stored = storableText(text);
    expect(stored).toBe(expected);
    expect(stored.isWellFormed()).toBe(true);
  });
});
