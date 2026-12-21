import type { SVGProps } from "react";

/**
 * The LinkedIn icon, as a component of its own like GithubIcon (github-icon.tsx): lucide-react 1.0 removed the brand icons.
 * The three shapes are those of the `Linkedin` icon from lucide-react 0.474.0, unchanged.
 * Source: https://github.com/lucide-icons/lucide, licence ISC:
 *   Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of
 *   Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.
 * The ISC licence allows use and redistribution as long as this notice is kept.
 * Same interface as a Lucide icon: size via className, stroke width via strokeWidth (default 2), colour via currentColor.
 */
export function LinkedinIcon({ strokeWidth = 2, ...props }: Omit<SVGProps<SVGSVGElement>, "ref">) {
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
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
      <rect width="4" height="12" x="2" y="9" />
      <circle cx="4" cy="4" r="2" />
    </svg>
  );
}
