import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

// `npm run lint` calls the ESLint CLI (`eslint . --max-warnings 0`), not `next lint`, which is gone with Next 16 (#138). The
// Next rules come as a flat config from `eslint-config-next`. Unlike `next lint`, `eslint .` sees the whole tree, hence the ignore list:
// build outputs and generated files don't belong to it (`.next` alone was over 40,000 messages and five minutes).
const eslintConfig = [
  {
    ignores: [
      ".next/**",
      ".claude/**",
      "out/**",
      "build/**",
      "dist/**",
      "coverage/**",
      "test-results/**",
      "playwright-report/**",
      "screenshots_Docs/**",
      "public/**",
      "next-env.d.ts",
      // Own packages without dependencies, with their own checks (node --check, node:test, mutations) in .github/workflows/cli.yml and skill.yml.
      "cli/**",
      "skill/**",
    ],
  },
  ...coreWebVitals,
  ...typescript,
  {
    // The compiler rules from eslint-plugin-react-hooks 7 (in the default configuration with Next 16) are for the
    // React Compiler, which this project doesn't use. They flag patterns that run correctly without it (setState
    // in an effect to read the browser, refs in handlers); off until a task of its own converts the code.
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
      "react-hooks/purity": "off",
    },
  },
  {
    rules: {
      // A leading underscore means "intentionally unused" (parameters of stand-ins in tests).
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Playwright's `use` in the fixtures is no React hook.
    files: ["e2e/**"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
];

export default eslintConfig;
