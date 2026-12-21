"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { needsFreshDocument } from "@/shared/lib/third-party-paths";

/**
 * Reloads the page when a page change in the browser reaches a page whose third party (Cloudflare Turnstile) the loaded
 * document's policy blocks.
 *
 * Why, in detail: shared/lib/third-party-paths.ts. In short: the content security policy comes with the document and depends on
 * the path; Next.js changes the page without a new document. Without this component the captcha fails after the way start page →
 * login or after signing out.
 *
 * A reload AFTER the change is chosen instead of intercepting the clicks because it catches every way: links, `router.push`,
 * back/forward, server-side redirects. The price is a short flash of the target page. A loop is ruled out: after the reload the
 * document's path is the current one, and `needsFreshDocument` is then false.
 *
 * Nothing is rendered. Mounted in the root layout (tests/guards/fresh-document.test.ts pins that); a client component with
 * `usePathname` doesn't make the public pages dynamic (static-public-pages.test.ts).
 */
export function FreshDocumentForThirdParties() {
  const pathname = usePathname();
  // The path under which THIS document was loaded: the layout hangs across page changes, the initial value stays. On the server
  // null, there is nothing to load.
  const [documentPath] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.location.pathname
  );

  useEffect(() => {
    if (documentPath !== null && needsFreshDocument(documentPath, pathname)) {
      window.location.reload();
    }
  }, [documentPath, pathname]);

  return null;
}
