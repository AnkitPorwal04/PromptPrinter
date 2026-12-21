import { ImageResponse } from "next/og";

// The preview card (1200 x 630) when sharing a link, drawn for the start page (app/opengraph-image.tsx) and for every help,
// comparison and task page (app/og/[kind]/[slug]/route.tsx). Both routes run on the edge runtime, so the module needs only next/og
// and no window branch.

export const SOCIAL_CARD_SIZE = { width: 1200, height: 630 };

// The card is drawn as an image, without the app's CSS variables: the brand colours stand here as values.
const BACKGROUND = "#0C0E12";
const ACCENT = "#8FCDF2";
const TEXT = "#E8EBEF";
/** ACCENT as numbers, for the steps with opacity. */
const ACCENT_RGB = "143,205,242";

/** A page's title, or the start page's slogan in two colours. */
export type SocialCardTitle = string | { lead: string; highlight: string };

/**
 * The hostname at the bottom right of the card: NEXT_PUBLIC_APP_URL without scheme and trailing slash. A wrong value would only show
 * in shared previews, it is in an image. Without the variable localhost applies, in production the start requires it
 * (server/env.ts). Not siteUrl(): its window branch doesn't belong in the edge bundle.
 */
export function displayHost(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL;
  if (!raw) return "localhost:3000";
  return raw.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

export function renderSocialCard({
  label,
  title,
  headers,
}: {
  /** The small line above the title. */
  label: string;
  title: SocialCardTitle;
  headers?: Record<string, string>;
}) {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BACKGROUND,
          backgroundImage: `radial-gradient(900px 480px at 75% 0%, rgba(${ACCENT_RGB},0.18), transparent)`,
          padding: "80px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <div
            style={{
              fontSize: 22,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: ACCENT,
              border: `1px solid rgba(${ACCENT_RGB},0.4)`,
              background: `rgba(${ACCENT_RGB},0.12)`,
              borderRadius: 999,
              padding: "8px 18px",
            }}
          >
            {label}
          </div>
        </div>

        {titleBlock(title)}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            color: "rgba(255,255,255,0.55)",
            fontSize: 28,
          }}
        >
          <div style={{ display: "flex", color: "white", fontWeight: 600 }}>PromptPrinter</div>
          <div style={{ display: "flex" }}>{displayHost()}</div>
        </div>
      </div>
    ),
    { ...SOCIAL_CARD_SIZE, headers }
  );
}

function titleBlock(title: SocialCardTitle) {
  const type = { fontWeight: 700, letterSpacing: "-0.03em" } as const;

  if (typeof title === "string") {
    // A long title gets a smaller font so it fits on the card.
    const fontSize = title.length > 48 ? 56 : 72;
    return <div style={{ ...type, display: "flex", fontSize, lineHeight: 1.1, color: TEXT }}>{title}</div>;
  }

  return (
    <div style={{ ...type, display: "flex", flexWrap: "wrap", fontSize: 76, lineHeight: 1.05 }}>
      <span style={{ color: TEXT }}>{title.lead}</span>
      <span style={{ color: ACCENT }}>{title.highlight}</span>
    </div>
  );
}
