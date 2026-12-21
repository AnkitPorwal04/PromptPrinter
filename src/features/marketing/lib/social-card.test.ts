import { describe, expect, it } from "vitest";
import { DOCS_ORDER } from "@/shared/lib/docs-nav";
import { COMPARISONS } from "./comparisons";
import { TASK_GUIDES } from "./task-guides";
import { slugFromSegment, socialCardFor, socialImageUrl } from "./social-card";

describe("socialImageUrl", () => {
  // The proxy's matcher leaves out paths with an image extension (src/proxy.ts). Without .png a signed-out crawler would get a
  // redirect instead of the card.
  it("endet auf .png, damit der Proxy die Karte durchlässt", () => {
    expect(socialImageUrl("docs", "getting-started")).toBe("/og/docs/getting-started.png");
    expect(socialImageUrl("compare", "prompt-templates")).toBe("/og/compare/prompt-templates.png");
    expect(socialImageUrl("tasks", "create-a-study-plan")).toBe("/og/tasks/create-a-study-plan.png");
  });

  it("lässt sich mit slugFromSegment umkehren", () => {
    expect(slugFromSegment("getting-started.png")).toBe("getting-started");
    expect(slugFromSegment("getting-started")).toBe("getting-started");
  });
});

describe("socialCardFor", () => {
  it("hat für jeden Hilfe-Artikel eine Karte mit dessen Titel", () => {
    for (const doc of DOCS_ORDER) {
      expect(socialCardFor("docs", doc.slug), doc.slug).toEqual({ label: "Help", title: doc.title });
    }
  });

  it("hat für jeden Vergleich eine Karte mit dessen Frage", () => {
    for (const comparison of COMPARISONS) {
      expect(socialCardFor("compare", comparison.slug), comparison.slug).toEqual({
        label: "Comparison",
        title: comparison.question,
      });
    }
  });

  it("hat für jede Aufgabenseite eine Karte mit deren Frage", () => {
    for (const guide of TASK_GUIDES) {
      expect(socialCardFor("tasks", guide.slug), guide.slug).toEqual({ label: "Task", title: guide.question });
    }
  });

  it("kennt weder fremde Arten noch unbekannte Seiten", () => {
    expect(socialCardFor("docs", "gibt-es-nicht")).toBeNull();
    expect(socialCardFor("compare", "gibt-es-nicht")).toBeNull();
    expect(socialCardFor("tasks", "gibt-es-nicht")).toBeNull();
    expect(socialCardFor("vergleich", "prompt-templates")).toBeNull();
  });
});
