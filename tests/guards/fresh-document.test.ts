import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The content security policy allows Cloudflare Turnstile only to the paths that load it, and it comes with the document. A page
// change in the browser keeps the first page's policy; without the component below the captcha fails after "start page → login"
// and after signing out (shared/lib/third-party-paths.ts explains it).
// The component does its job only if it stands IN THE ROOT LAYOUT: a layout below doesn't hang across every change. If it falls
// out when the layout is rebuilt, nobody notices until someone signs out and can't sign in again. Hence the guard.

const ROOT = process.cwd();
const layout = readFileSync(join(ROOT, "src", "app", "layout.tsx"), "utf8");

describe("Neues Dokument beim Wechsel zu Seiten mit Drittanbieter", () => {
  it("das Root-Layout bindet FreshDocumentForThirdParties ein", () => {
    expect(layout).toContain("<FreshDocumentForThirdParties />");
    expect(layout).toContain('from "@/shared/providers/fresh-document-for-third-parties"');
  });
});
