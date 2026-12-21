import type { SVGProps } from "react";

/**
 * The GitHub icon, as a component of its own instead of from lucide-react.
 *
 * lucide-react 1.0 removed all brand icons (Chromium, Codepen, Codesandbox, Dribbble, Facebook, Figma, Framer, Github, Gitlab,
 * Instagram, LinkedIn, Pocket, RailSymbol, Slack; migration guide at lucide.dev/guide/react/migration). This icon was the only one
 * the app used from them (project-brain.tsx). As a component of its own it behaves the same with lucide-react 0.474 and 1.x, and
 * the icon looks exactly as before.
 *
 * The two paths are those of the `Github` icon from lucide-react 0.474.0, unchanged. Source: https://github.com/lucide-icons/lucide,
 * licence ISC:
 *   Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of
 *   Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.
 * The ISC licence allows use and redistribution as long as this notice is kept (the full licence text lies in
 * node_modules/lucide-react/LICENSE).
 *
 * Same interface as a Lucide icon, as far as the app uses it: size via className (the attributes 24 x 24 are Lucide's default),
 * stroke width via strokeWidth (default 2), colour via currentColor.
 */
export function GithubIcon({ strokeWidth = 2, ...props }: Omit<SVGProps<SVGSVGElement>, "ref">) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      // Pure decoration next to a label, like every other icon of the app.
      aria-hidden="true"
      {...props}
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}
