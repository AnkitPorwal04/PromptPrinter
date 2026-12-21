import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ComponentType } from "react";
import { describe, expect, it, vi } from "vitest";
import { serverHtml } from "@tests/support/static-page";
import LoginPage from "./login/page";
import SignupPage from "./signup/page";
import SecondFactorPage from "./login/second-factor/page";

// Sign-in, sign-up and the second factor are static pages from the CDN (`X-Nextjs-Prerender: 1`). Their HTML must already contain
// the form: with `useSearchParams` in a Suspense without a fallback only the title would stand there, and on slow 4G the form
// would come only after about 5 s. Next falls back to the browser at prerender time as soon as a component reads
// `useSearchParams`; a test outside Next doesn't see that, so it also checks the source. Whether the built HTML is right is
// checked by e2e/prod/produktion.spec.ts.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

const SRC = join(process.cwd(), "src");
// The code without comments: the pages explain in a comment why they get by without Suspense.
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const PAGES: { route: string; Page: ComponentType; page: string; component: string; heading: string; field: string }[] = [
  {
    route: "/login",
    Page: LoginPage,
    page: "app/(auth)/login/page.tsx",
    component: "features/auth/components/sign-in-experience.tsx",
    heading: "Welcome back",
    field: 'id="login-email"',
  },
  {
    route: "/signup",
    Page: SignupPage,
    page: "app/(auth)/signup/page.tsx",
    component: "features/auth/components/sign-up-experience.tsx",
    heading: "Create your account",
    field: 'id="signup-email"',
  },
  {
    route: "/login/second-factor",
    Page: SecondFactorPage,
    page: "app/(auth)/login/second-factor/page.tsx",
    component: "features/auth/components/second-factor-experience.tsx",
    heading: "One more step",
    field: 'id="mfa-code"',
  },
];

describe("Anmeldeseiten, statisch mit Formular", () => {
  it.each(PAGES)("$route rendert das Formular auf dem Server", ({ route, Page, heading, field }) => {
    const html = serverHtml(<Page />, route);
    expect(html).toContain(heading);
    expect(html).toContain(field);
  });

  it.each(PAGES)("$route liest die Adresse nicht beim Rendern", ({ page, component }) => {
    for (const file of [page, component, "features/auth/components/oauth-buttons.tsx"]) {
      expect(code(file), file).not.toMatch(/useSearchParams/);
    }
    expect(code(page), page).not.toMatch(/Suspense/);
  });
});
