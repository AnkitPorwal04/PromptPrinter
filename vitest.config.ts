import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

// *.test.ts runs in Node (pure helpers, no DOM), *.test.tsx in jsdom with Testing Library. Separate projects for that, because
// Vitest doesn't choose the environment by file patterns. The alias "@" mirrors tsconfig, so tests import modules like the app does.
//
// `server-only` is a marker package: outside a React Server Component graph it resolves to a module whose only statement is
// `throw`. Next applies the "react-server" export condition and gets the empty build; Vitest runs plain Node and would get the
// throwing one, so every test touching a guarded module (crypto, llm, rate-limit, …) would fail at import time. Aliasing to the
// same empty module Next resolves to keeps the guard meaningful in the app without making it a test-only obstacle. `client-only`
// needs no entry — its default build is already the empty one.
const alias = {
  "@": path.resolve(process.cwd(), "src"),
  // Test helpers live under tests/, not in src/ — test code doesn't belong in the production tree (and so not in its layer check either).
  "@tests": path.resolve(process.cwd(), "tests"),
  "server-only": path.resolve(process.cwd(), "node_modules/server-only/empty.js"),
};
// Only for the jsdom projects: the file loads Testing Library and jest-dom, about 0.3 s per file, and the Node tests need neither.
// They run in a process of their own per file, a set `process.env` doesn't reach the next file there.
const setupFiles = ["./vitest.setup.ts"];
// The full run occupies all cores locally, then even a healthy test breaks the default limit of 5 s. Stands in every project: the projects don't inherit the values from `test`.
const testTimeout = 20_000;
// These files replace `window.location` via `Object.defineProperty`. In the vm context of `vmThreads` that is jsdom's real
// property and can't be redefined ("Cannot redefine property: location"), so they run in processes of their own. Another test file that replaces `location` belongs in this list.
const replacesLocation = [
  "src/features/settings/components/delete-account.test.tsx",
  "src/shared/providers/fresh-document-for-third-parties.test.tsx",
];

export default defineConfig({
  test: {
    // Measured only when asked for (`npm run test:coverage`); `npm run test` doesn't measure. Deliberately no `thresholds`: the
    // measurement reports, it doesn't trip (#221). `include` counts files no test loads as well, otherwise a never executed file
    // would be invisible and the quota too pretty. The script scripts/coverage-summary.mjs adds the json-summary up per directory.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/**/*.d.ts"],
      reporter: ["text-summary", "json-summary"],
      // Write a report also on a red test: the measurement shouldn't hang on a test.
      reportOnFailure: true,
      reportsDirectory: "./coverage",
    },
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "node",
          environment: "node",
          // tests/guards/ carries the repo-wide invariant scans (contrast, server-only marker). They test no single module but the source
          // tree, and would have no subject under src/ to sit next to — the x.test.ts-next-to-x.ts rule continues to apply to everything else.
          include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
          testTimeout,
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "jsdom",
          environment: "jsdom",
          // Every worker loads jsdom only once instead of per file, every file still gets its own window in a vm context of its own. The
          // files of one worker share `process` (vitest.setup.ts resets `env`).
          pool: "vmThreads",
          include: ["src/**/*.test.tsx"],
          exclude: [...configDefaults.exclude, ...replacesLocation],
          setupFiles,
          testTimeout,
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "jsdom-location",
          environment: "jsdom",
          include: replacesLocation,
          setupFiles,
          testTimeout,
        },
      },
    ],
  },
});
