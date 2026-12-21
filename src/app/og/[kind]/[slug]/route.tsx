import { slugFromSegment, socialCardFor } from "@/features/marketing/lib/social-card";
import { renderSocialCard } from "@/features/marketing/lib/social-card-image";

// The preview card of a help, comparison or task page: the start page's card with the page's title instead of the slogan. Edge for
// the same reason as in app/opengraph-image.tsx.
export const runtime = "edge";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ kind: string; slug: string }> }
) {
  const { kind, slug } = await params;
  const card = socialCardFor(kind, slugFromSegment(slug));
  if (!card) return new Response("Not found", { status: 404 });

  return renderSocialCard({
    label: card.label,
    title: card.title,
    // With next/og's default (max-age=0) every call asks anew. A title can change, the card should follow it, but not be redrawn every
    // time: an hour in the browser, a day in the CDN.
    headers: { "cache-control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
