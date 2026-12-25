import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";
import { LIGHT_THEME_COLOR } from "@/shared/lib/theme-colors";

describe("web app manifest", () => {
  it("starts the installed app in the chat with the public theme", () => {
    expect(manifest()).toMatchObject({
      name: "PromptPrinter",
      short_name: "PromptPrinter",
      id: "/chats/new",
      start_url: "/chats/new",
      scope: "/",
      display: "standalone",
      theme_color: LIGHT_THEME_COLOR,
      background_color: "#ebf4fa",
    });
  });

  it("links same-origin PNG assets of the advertised installable sizes", () => {
    const icons = manifest().icons!;
    expect(icons.map(({ sizes, purpose }) => [sizes, purpose])).toEqual([
      ["192x192", "any"], ["512x512", "any"], ["512x512", "maskable"],
    ]);
    for (const icon of icons) {
      expect(icon.src).toMatch(/^\/icons\/[\w-]+\.png$/);
      expect(icon.type).toBe("image/png");
      const png = readFileSync(join(process.cwd(), "public", icon.src));
      expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
    }
  });
});
