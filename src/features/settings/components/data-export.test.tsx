import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { DataExport } from "./data-export";
import { de } from "@/shared/i18n/messages/de";

describe("DataExport", () => {
  it("ist ein Download-Link auf die Export-Route, kein Skript", () => {
    render(<DataExport />);
    const link = screen.getByRole("link", { name: de.settings.dataExport.button });
    expect(link).toHaveAttribute("href", "/api/account/export");
    expect(link).toHaveAttribute("download");
  });

  it("sagt, was drin ist und was nicht, in einem Satz", () => {
    render(<DataExport />);
    expect(screen.getByText(de.settings.dataExport.body)).toBeInTheDocument();
    // That API keys aren't included is part of the promise and must not silently drop out of the text.
    expect(de.settings.dataExport.body).toMatch(/API-Keys/);
  });
});
