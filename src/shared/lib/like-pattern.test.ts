import { describe, expect, it } from "vitest";
import { likePattern, needsSieve } from "./like-pattern";

describe("likePattern", () => {
  it.each([
    ["plan", "%plan%"],
    ["50%", "%50\\%%"],
    ["a_b", "%a\\_b%"],
    ["c\\d", "%c\\\\d%"],
    ["x*y*", "%x_y_%"],
    ["\\*", "%\\\\_%"],
    ["a,b.(c)", "%a,b.(c)%"],
  ])("%s wird zu %s", (text, pattern) => {
    expect(likePattern(text)).toBe(pattern);
  });

  it("nur ein Stern kann mehr Zeilen liefern als gesucht", () => {
    expect(needsSieve("x*y")).toBe(true);
    expect(needsSieve("50% a_b c\\d")).toBe(false);
  });
});
