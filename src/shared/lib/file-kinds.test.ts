import { describe, expect, it } from "vitest";
import { extensionOf, fileKind, hasAllowedExtension } from "./file-kinds";

describe("extensionOf", () => {
  it.each([
    ["notes.MD", ".md"],
    ["archive.tar.gz", ".gz"],
    [".env", ".env"],
    ["ends-with-a-dot.", "."],
    ["Makefile", ""],
    ["", ""],
  ])("%j has the extension %j", (name, extension) => expect(extensionOf(name)).toBe(extension));
});

describe("fileKind", () => {
  // One representative per class, plus the names where two classes overlap.
  it.each([
    ["README.md", "text"],
    ["src/app/page.TSX", "text"],
    ["Screenshot.JPEG", "image"],
    ["package-lock.json", "lockfile"],
    ["C:\\repo\\pnpm-lock.yaml", "lockfile"],
    ["unknown.lock", "lockfile"],
    ["package-lock.json.md", "text"],
    ["my-package-lock.json", "text"],
    ["bun.lockb", null],
    ["photo.gif", null],
    ["Makefile", null],
    ["folder.md/binary.exe", null],
    ["", null],
  ])("%j is %j", (name, kind) => {
    expect(fileKind(name)).toBe(kind);
    expect(hasAllowedExtension(name)).toBe(kind !== null);
  });
});
