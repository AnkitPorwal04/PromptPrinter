import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const change = vi.fn();
let pending = false;
vi.mock("@/shared/i18n/use-change-locale", () => ({ useChangeLocale: () => ({ change, pending }) }));

import { LOCALES, LOCALE_NAMES, type Locale } from "@/shared/i18n/locales";
import { messagesFor } from "@/server/i18n";
import { I18nProvider } from "@/shared/i18n/provider";
import { LanguagePreference } from "./language-preference";

function show(locale: Locale) {
  render(
    <I18nProvider locale={locale} messages={messagesFor(locale)}>
      <LanguagePreference />
    </I18nProvider>
  );
}
const option = (locale: Locale) => screen.getByRole("radio", { name: LOCALE_NAMES[locale] });
const first = LOCALES[0];
const second = LOCALES[1];
const last = LOCALES[LOCALES.length - 1];
const beforeLast = LOCALES[LOCALES.length - 2];

beforeEach(() => {
  change.mockReset();
  pending = false;
});

describe("LanguagePreference", () => {
  it("offers every language in its own name and marks the current one", () => {
    show(second);
    expect(screen.getAllByRole("radio").map((el) => el.textContent)).toEqual(LOCALES.map((l) => LOCALE_NAMES[l]));
    for (const locale of LOCALES) {
      expect(option(locale)).toHaveAttribute("aria-checked", String(locale === second));
      expect(option(locale)).toHaveAttribute("tabindex", locale === second ? "0" : "-1");
      expect(option(locale)).toHaveAttribute("lang", locale);
    }
  });

  it("switches on a click, but not to the language that is already set", () => {
    show(first);
    fireEvent.click(option(first));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(option(last));
    expect(change).toHaveBeenCalledExactlyOnceWith(last);
  });

  // Every key at both ends of the list, where the selection wraps around.
  it.each<[string, Locale, Locale]>([
    ["ArrowRight", first, second],
    ["ArrowDown", first, second],
    ["ArrowRight", last, first],
    ["ArrowDown", last, first],
    ["ArrowLeft", first, last],
    ["ArrowUp", first, last],
    ["ArrowLeft", last, beforeLast],
    ["ArrowUp", last, beforeLast],
    ["Home", last, first],
    ["End", first, last],
  ])("%s on %s selects and focuses %s", (key, from, to) => {
    show(from);
    // fireEvent returns false when the handler prevented the default, here the page scrolling along.
    expect(fireEvent.keyDown(option(from), { key })).toBe(false);
    expect(change).toHaveBeenCalledExactlyOnceWith(to);
    expect(option(to)).toHaveFocus();
  });

  it.each(["Tab", "Enter", "a"])("leaves %s to the browser", (key) => {
    show(first);
    expect(fireEvent.keyDown(option(first), { key })).toBe(true);
    expect(change).not.toHaveBeenCalled();
  });

  it("reports itself busy while the switch is running", () => {
    pending = true;
    show(first);
    expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-busy", "true");
  });
});
