import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The GSAP line (how-it-works-spine.tsx) is pure decoration; its chunk should only load when the step bar comes near the visible
// area, not when the landing page hydrates. next/dynamic is replaced by a placeholder here: whether it is in the tree is exactly the
// question of whether the chunk is requested.
vi.mock("next/dynamic", () => ({
  default: () =>
    function SpineStub() {
      return <div data-testid="spine" />;
    },
}));

// reduced-motion switchable, otherwise framer-motion stays real: the server never knows the setting, the browser does.
const motion = vi.hoisted(() => ({ reduce: false }));
vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("framer-motion")>();
  return { ...actual, useReducedMotion: () => motion.reduce };
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { HowItWorks, PULSE_STAGGER_S, SPINE_MARGIN } from "./how-it-works";

type Callback = (entries: Partial<IntersectionObserverEntry>[], observer: unknown) => void;

class FakeObserver {
  static all: FakeObserver[] = [];
  targets: Element[] = [];
  constructor(
    public callback: Callback,
    public options: IntersectionObserverInit = {}
  ) {
    FakeObserver.all.push(this);
  }
  observe(target: Element) {
    this.targets.push(target);
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

// FakeObserver.all isn't cleared between tests: framer-motion may share one observer per setting across all renderings, also across
// tests, and then creates it only the first time.
beforeEach(() => {
  motion.reduce = false;
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The pulse around the three nodes runs by CSS (`.finn-pulse` in app/globals.css) and is always in the tree: rendering it only
// without reduced motion would give different HTML on the server than in the browser (React error #418).
describe("HowItWorks, Puls der Knoten", () => {
  const css = readFileSync(join(process.cwd(), "src", "app", "globals.css"), "utf8").replace(/\s+/g, " ");
  const rings = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".finn-pulse")];

  it("rendert je Schritt einen Ring, je um 0,45 s versetzt", () => {
    const { container } = render(<HowItWorks />);
    expect(PULSE_STAGGER_S).toBe(0.45);
    expect(rings(container).map((r) => r.style.animationDelay)).toEqual(["0s", "0.45s", "0.9s"]);
    for (const ring of rings(container)) {
      expect(ring).toHaveAttribute("aria-hidden");
      expect(ring.className).toContain("rounded-full");
    }
  });

  it("rendert unter reduzierter Bewegung dasselbe HTML wie ohne", () => {
    const { container: normal } = render(<HowItWorks />);
    const withMotion = rings(normal).map((r) => r.outerHTML);
    motion.reduce = true;
    const { container: reduced } = render(<HowItWorks />);
    expect(rings(reduced).map((r) => r.outerHTML)).toEqual(withMotion);
  });

  it("pulsiert per CSS: 2,8 s, ease-out, Grösse 1 bis 1,6, Deckkraft 0,55 bis 0", () => {
    expect(css).toContain(".finn-pulse { animation: finn-pulse 2.8s ease-out infinite both; }");
    expect(css).toContain(
      "@keyframes finn-pulse { 0%, 100% { transform: scale(1); opacity: 0.55; } 50% { transform: scale(1.6); opacity: 0; } }"
    );
  });

  it("versteckt die Ringe unter prefers-reduced-motion", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\.finn-pulse \{ display: none; \}/);
  });
});

describe("HowItWorks, Server und Browser", () => {
  // The server always renders without reduced motion, the browser's first pass with the visitor's setting. If even one attribute
  // differs, React reports an error when hydrating and leaves the server HTML in place.
  it("liefert unter reduzierter Bewegung in der ganzen Sektion dasselbe HTML wie der Server", () => {
    const server = renderToStaticMarkup(<HowItWorks />);
    motion.reduce = true;
    expect(renderToStaticMarkup(<HowItWorks />)).toBe(server);
  });

  it("hydriert unter reduzierter Bewegung ohne Fehler", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(<HowItWorks />);

    motion.reduce = true;
    const recovered: unknown[] = [];
    const root = await act(async () =>
      hydrateRoot(container, <HowItWorks />, { onRecoverableError: (error) => recovered.push(error) })
    );

    expect(errors.mock.calls.map((call) => String(call[0]))).toEqual([]);
    expect(recovered).toEqual([]);
    act(() => root.unmount());
    container.remove();
    errors.mockRestore();
  });

  it("nimmt die dekorativen Knoten aus der Tab-Reihenfolge", () => {
    const { container } = render(<HowItWorks />);
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(0);
  });
});

describe("HowItWorks, GSAP-Linie", () => {
  // The youngest observer with the bar's margin; its last observed target belongs to the running render.
  const newestSpineObserver = () => FakeObserver.all.findLast((o) => o.options.rootMargin === SPINE_MARGIN);

  it("lädt die Linie erst, wenn die Schrittleiste auf 600 px herankommt", () => {
    render(<HowItWorks />);
    expect(screen.queryByTestId("spine")).toBeNull();

    const spineObserver = newestSpineObserver();
    expect(spineObserver, `kein IntersectionObserver mit rootMargin ${SPINE_MARGIN}`).toBeDefined();
    expect(SPINE_MARGIN).toBe("600px 0px");

    const target = spineObserver!.targets.at(-1)!;
    act(() => {
      spineObserver!.callback([{ isIntersecting: true, target, intersectionRatio: 1 }], spineObserver);
    });
    expect(screen.getByTestId("spine")).toBeInTheDocument();
  });

  it("behält die Linie, wenn die Leiste den Bereich wieder verlässt", () => {
    render(<HowItWorks />);
    const spineObserver = newestSpineObserver()!;
    const target = spineObserver.targets.at(-1)!;
    act(() => {
      spineObserver.callback([{ isIntersecting: true, target, intersectionRatio: 1 }], spineObserver);
    });
    act(() => {
      spineObserver.callback([{ isIntersecting: false, target, intersectionRatio: 0 }], spineObserver);
    });
    expect(screen.getByTestId("spine")).toBeInTheDocument();
  });
});
