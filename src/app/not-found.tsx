import Link from "next/link";
import { Home } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Mascot } from "@/shared/brand/mascot";

export const metadata = { title: "Page not found" };

// Root 404 for unmatched public URLs. Renders inside the root layout, so the
// fonts and globals.css are available, no shell, just a centered full page.
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-md text-center">
        <Mascot state="sad" size={104} priority className="mx-auto mb-5" />
        <div className="mb-3 inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-accent-text">
          404
        </div>
        <h1 className="mb-3 text-[32px] md:text-[40px] leading-[1.05] tracking-[-0.03em] font-semibold text-foreground">
          Page not found
        </h1>
        <p className="mb-7 text-[14px] text-secondary">
          Nothing lives at this address. The page may have moved, or it no
          longer exists.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="primary" asChild>
            <Link href="/">
              <Home className="h-4 w-4" />
              Go to the home page
            </Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/chats">Go to the app</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
