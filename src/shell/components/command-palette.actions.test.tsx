import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tablesClient } from "@tests/support/supabase-tables";
import { fmt } from "@/shared/i18n/format";
import { I18nProvider } from "@/shared/i18n/provider";
import { LOCALES, LOCALE_NAMES } from "@/shared/i18n/locales";
import { de } from "@/shared/i18n/messages/de";
import { en } from "@/shared/i18n/messages/en";
import { CommandPalette } from "./command-palette";

// The group "Actions" (#550): each action can be found by typing, does its work and closes the palette.

const push = vi.fn();
vi.mock("@/shared/ui/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const setTheme = vi.fn();
let resolvedTheme: string | undefined;
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme, setTheme }) }));

const changeLocale = vi.fn();
vi.mock("@/shared/i18n/use-change-locale", () => ({ useChangeLocale: () => ({ change: changeLocale, pending: false }) }));

vi.mock("@/shared/supabase/client", () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: "user-1" } } } }) },
    from: tablesClient().from,
  }),
}));

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Auslöser</button>
      <CommandPalette open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const palette = () => screen.queryByRole("dialog", { name: de.palette.dialog });

async function openPalette() {
  render(<Harness />);
  const opener = screen.getByText("Auslöser");
  opener.focus();
  fireEvent.click(opener);
  const field = await screen.findByRole("textbox", { name: de.palette.input });
  await waitFor(() => expect(field).toHaveFocus());
  return { opener, field };
}

/** Types `query` and presses Enter on the first hit, which must be `label`. */
async function run(query: string, label: string) {
  const opened = await openPalette();
  fireEvent.change(opened.field, { target: { value: query } });
  expect(document.querySelector('[data-active="true"]')).toHaveTextContent(label);
  fireEvent.keyDown(opened.field, { key: "Enter" });
  await waitFor(() => expect(palette()).not.toBeInTheDocument());
  return opened;
}

beforeEach(() => {
  resolvedTheme = "dark";
  for (const mock of [push, setTheme, changeLocale]) mock.mockClear();
});

describe("CommandPalette: Aktionen (#550)", () => {
  it("Neuer Chat führt auf seine Seite", async () => {
    await run("neuer chat", de.nav.newChat);
    expect(push).toHaveBeenCalledWith("/chats/new");
  });

  it("Neues Projekt öffnet den Dialog mit dem Namensfeld, Abbrechen gibt den Fokus zurück", async () => {
    const { opener } = await run("neues projekt", de.projects.newProject);
    expect(screen.getByRole("dialog", { name: de.projects.newProjectDialog })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(de.projects.nameLabel)).toHaveFocus());
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: de.common.cancel }));
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("zeigt im Dialog für ein neues Projekt den Satz der Projekt-Grenze", async () => {
    const answer = new Response('{"detail":"Projekt-Limit erreicht."}', {
      status: 403,
      headers: { "content-type": "application/problem+json" },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer));
    await run("neues projekt", de.projects.newProject);
    fireEvent.change(screen.getByLabelText(de.projects.nameLabel), { target: { value: "Viertes" } });
    fireEvent.click(screen.getByRole("button", { name: de.projects.create }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Projekt-Limit erreicht.");
    vi.unstubAllGlobals();
  });

  it.each([
    ["dark", "light", de.palette.themeToLight],
    ["light", "dark", de.palette.themeToDark],
  ])("bei %s bietet sie nur das andere Erscheinungsbild an und schaltet auf %s", async (now, other, label) => {
    resolvedTheme = now;
    const { opener } = await run("erscheinungsbild", label);
    expect(setTheme.mock.calls).toEqual([[other]]);
    expect(opener).toHaveFocus();
  });

  it("wechselt zu einer Sprache, die man bei ihrem eigenen Namen findet", async () => {
    const { opener } = await run("français", fmt(de.palette.changeLanguage, { name: "Français" }));
    expect(changeLocale.mock.calls).toEqual([["fr"]]);
    expect(opener).toHaveFocus();
  });

  it("bietet alle Sprachen ausser der aktiven an", async () => {
    render(
      <I18nProvider locale="en" messages={en}>
        <CommandPalette open onClose={() => {}} />
      </I18nProvider>
    );
    await act(async () => {});
    const offered = LOCALES.filter((locale) =>
      screen.queryByRole("button", { name: fmt(en.palette.changeLanguage, { name: LOCALE_NAMES[locale] }) })
    );
    expect(offered).toEqual(["de", "fr", "it", "es"]);
  });

  it("öffnet die Hilfe in einem eigenen Tab, die Seite bleibt", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await run("hilfe", de.nav.help);
    expect(open).toHaveBeenCalledWith("/docs", "_blank", "noopener");
    expect(push).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("stehen unter einer Überschrift, und Abmelden gehört nicht dazu", async () => {
    await openPalette();
    expect(screen.getAllByText(de.palette.groupActions)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: de.nav.signOut })).not.toBeInTheDocument();
  });
});
