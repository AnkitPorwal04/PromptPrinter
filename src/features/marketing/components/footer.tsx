import Link from "next/link";
import { Globe } from "lucide-react";
import { Mascot } from "@/shared/brand/mascot";
import { Button } from "@/shared/ui/button";
import { GithubIcon } from "@/shared/ui/github-icon";
import { LinkedinIcon } from "@/shared/ui/linkedin-icon";
import { REPO_URL } from "@/features/marketing/lib/open-source";
import { LINKEDIN_URL, PORTFOLIO_URL } from "@/features/marketing/lib/author-links";
import { cn } from "@/shared/lib/utils";

// Finn's farewell: the page begins with him and ends with him. On the left Finn, a sentence in his voice and three blue buttons to
// the outside (the code, LinkedIn, the portfolio), on the right the pages in three columns with headings, below a line and the
// copyright. Everything set large, with bold column titles and plenty of air. Every public page appears exactly once here;
// footer.test.tsx checks that they exist.
export const FOOTER_GROUPS = [
  {
    title: "Product",
    links: [
      // A jump target on the landing page, not a route. The leading "/" matters: the footer is on every public page, a bare "#features"
      // would jump into nothing there.
      { href: "/#features", label: "Features" },
      { href: "/open-source", label: "Open Source" },
      { href: "/skill", label: "Skill" },
      { href: "/terminal", label: "CLI" },
      { href: "/mcp", label: "MCP" },
    ],
  },
  {
    title: "Help and contact",
    links: [
      { href: "/docs", label: "Help" },
      { href: "/prompt-engineering", label: "Prompting guide" },
      { href: "/compare", label: "Comparisons" },
      { href: "/about", label: "About PromptPrinter" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/legal-notice", label: "Legal notice" },
      { href: "/privacy", label: "Privacy" },
      { href: "/cookies", label: "Cookies" },
      { href: "/terms", label: "Terms" },
      { href: "/acceptable-use", label: "Acceptable use" },
    ],
  },
] as const;

/**
 * The three buttons to the outside, in this order. On a phone (below 640 px) GitHub and LinkedIn show only their icon, as a 44 px
 * square button so all three fit in a row; their name stays for screen readers. Portfolio has no well-known icon and keeps its name.
 */
export const FOOTER_BUTTONS = [
  { href: REPO_URL, label: "GitHub", Icon: GithubIcon, iconOnMobile: true },
  { href: LINKEDIN_URL, label: "LinkedIn", Icon: LinkedinIcon, iconOnMobile: true },
  { href: PORTFOLIO_URL, label: "Portfolio", Icon: Globe, iconOnMobile: false },
] as const;

export function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="container-x pb-12 pt-16 md:pt-20">
        {/* Side by side only from 1280 px: below that the three buttons don't fit in one row. */}
        <div className="grid gap-12 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <Mascot size={72} state="idle" alt="Finn" />
            <p className="mt-5 max-w-sm text-[18px] leading-[1.6] text-secondary">
              I turn your idea into the finished prompt. Free and open source.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {FOOTER_BUTTONS.map(({ href, label, Icon, iconOnMobile }) => (
                <Button
                  key={href}
                  asChild
                  variant="accent"
                  size="lg"
                  className={cn("text-base", iconOnMobile && "max-sm:w-12 max-sm:px-0")}
                >
                  <a href={href} target="_blank" rel="noopener">
                    <Icon className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden />
                    <span className={iconOnMobile ? "max-sm:sr-only" : undefined}>{label}</span>
                  </a>
                </Button>
              ))}
            </div>
          </div>

          <nav aria-label="Pages" className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3">
            {FOOTER_GROUPS.map((group) => (
              <div key={group.title}>
                <h2 className="text-[17px] font-bold tracking-[-0.01em] text-foreground md:text-[19px]">{group.title}</h2>
                <ul className="mt-4 space-y-1">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      {/* 40 px high, 44 px hit area on touch (globals.css), without stretching the list. */}
                      <Link
                        href={link.href}
                        className="touch-hit-y focus-glow relative inline-block rounded-sm py-2 text-base text-foreground/80 transition-colors duration-200 hover:text-accent-text md:text-[17px]"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <p className="mt-16 border-t border-border pt-8 text-[15px] text-tertiary">
          © {new Date().getFullYear()} PromptPrinter
        </p>
      </div>
    </footer>
  );
}
