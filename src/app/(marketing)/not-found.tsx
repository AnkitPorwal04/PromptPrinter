import { NotFoundMessage } from "@/features/marketing/components/not-found-message";

// 404 inside the website (an unknown comparison or task, a revoked shared prompt). The layout already brings header, footer and
// <main>, so there is no second <main> here, and the skip link gets its target.
export default function MarketingNotFound() {
  return (
    <section
      id="main-content"
      tabIndex={-1}
      className="flex min-h-screen items-center justify-center px-6 focus:outline-hidden"
    >
      <NotFoundMessage />
    </section>
  );
}
