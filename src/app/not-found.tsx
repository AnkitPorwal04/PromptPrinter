import { NotFoundMessage } from "@/features/marketing/components/not-found-message";

export const metadata = { title: "Page not found" };

// Root 404 for unmatched public URLs. Renders inside the root layout, so the
// fonts and globals.css are available, no shell, just a centered full page.
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <NotFoundMessage />
    </main>
  );
}
