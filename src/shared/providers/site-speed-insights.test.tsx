import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scrubSpeedInsightsEvent } from "@/shared/lib/speed-insights-event";
import { SiteSpeedInsights, measuresSpeed } from "./site-speed-insights";

// Don't run the package itself: it attaches a script to the <head>. We only want to know WHETHER and with WHICH beforeSend it is mounted.
const speedInsights = vi.fn((props: { beforeSend?: unknown }) => {
  void props;
  return null;
});
vi.mock("@vercel/speed-insights/next", () => ({
  SpeedInsights: (props: { beforeSend?: unknown }) => speedInsights(props),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  speedInsights.mockClear();
});

/** An environment without `VERCEL`, regardless of where the test runs. */
function stubOutsideVercel(nodeEnv: string) {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("VERCEL", "");
}

describe("SiteSpeedInsights", () => {
  it("misst auf Vercel im Produktions-Build und kürzt jede Adresse vor dem Senden", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL", "1");
    render(<SiteSpeedInsights />);
    expect(speedInsights).toHaveBeenCalledTimes(1);
    // Exactly this function, not any: without it chat identifiers and query parameters would go to Vercel.
    expect(speedInsights.mock.calls[0][0].beforeSend).toBe(scrubSpeedInsightsEvent);
  });

  it("misst ausserhalb von Vercel nicht, auch nicht im Produktions-Build (npm start, Docker-Image)", () => {
    // There /_vercel/speed-insights/ doesn't exist: the script would be a 404 per page with a console message.
    stubOutsideVercel("production");
    render(<SiteSpeedInsights />);
    expect(speedInsights).not.toHaveBeenCalled();
  });

  it("misst in der Entwicklung nicht, auch nicht unter vercel dev: dort würde die CSP das Debug-Skript blockieren", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL", "1");
    render(<SiteSpeedInsights />);
    expect(speedInsights).not.toHaveBeenCalled();
  });

  it("misst im Test nicht", () => {
    stubOutsideVercel("test");
    render(<SiteSpeedInsights />);
    expect(speedInsights).not.toHaveBeenCalled();
  });
});

describe("measuresSpeed", () => {
  it("verlangt beides: Produktions-Build und Vercel", () => {
    expect(measuresSpeed({ NODE_ENV: "production", VERCEL: "1" })).toBe(true);
    expect(measuresSpeed({ NODE_ENV: "production" })).toBe(false);
    expect(measuresSpeed({ NODE_ENV: "production", VERCEL: "" })).toBe(false);
    expect(measuresSpeed({ NODE_ENV: "production", VERCEL: "  " })).toBe(false);
    expect(measuresSpeed({ NODE_ENV: "development", VERCEL: "1" })).toBe(false);
    expect(measuresSpeed({ VERCEL: "1" })).toBe(false);
  });

  it("sieht eine eigene Installation mit SELF_HOSTED=1 nicht als Vercel", () => {
    expect(measuresSpeed({ NODE_ENV: "production", SELF_HOSTED: "1" })).toBe(false);
  });
});
