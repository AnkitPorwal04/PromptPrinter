import type { Metadata } from "next";

// Forms don't belong in the search index: whoever searches for "PromptPrinter" should land on the start page, not on a login
// field. `follow` stays on, the links on these pages (terms, privacy, start page) may be followed by a crawler. Applies to all four
// pages of the group. Each page sets the canonical itself: without its own `alternates` it would inherit the "/" from the root
// layout and thereby claim to be the start page.
export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

// Pass-through: every auth page (login, signup, password reset) renders its own
// full-bleed experience, so the group layout stays minimal.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
