import { describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  getSessionProfile: vi.fn(async (): Promise<{ settings: unknown } | null> => null),
  getSessionUser: vi.fn(async (): Promise<{ created_at: string } | null> => null),
}));
const cookieJar = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("@/server/session", () => session);
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => (cookieJar.value ? { value: cookieJar.value } : undefined) })),
}));

import { defaultLocaleFor, ENGLISH_DEFAULT_SINCE, getLocale, localeFromSettings, messagesFor, requestT } from "./i18n";
import { de } from "@/shared/i18n/messages/de";
import { en } from "@/shared/i18n/messages/en";

function req(cookie?: string) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: cookie ? { cookie } : {},
  });
}

describe("requestT", () => {
  // The website is English, new visitors see the app in English.
  it("falls back to English without a cookie", () => {
    expect(requestT(req()).locale).toBe("en");
    expect(requestT(req()).t).toBe(en);
  });

  it("reads pp-locale among other cookies", () => {
    expect(requestT(req("sb-token=abc; pp-locale=de; pp-sidebar=1")).locale).toBe("de");
  });

  it("serves English for pp-locale=en", () => {
    const { locale, t } = requestT(req("pp-locale=en"));
    expect(locale).toBe("en");
    expect(t.nav.settings).toBe("Settings");
  });

  it("serves French for pp-locale=fr", () => {
    const { locale, t } = requestT(req("pp-locale=fr"));
    expect(locale).toBe("fr");
    expect(t.nav.settings).toBe("Paramètres");
  });

  it("serves Italian for pp-locale=it", () => {
    const { locale, t } = requestT(req("pp-locale=it"));
    expect(locale).toBe("it");
    expect(t.nav.settings).toBe("Impostazioni");
  });

  it("serves Spanish for pp-locale=es", () => {
    const { locale, t } = requestT(req("pp-locale=es"));
    expect(locale).toBe("es");
    expect(t.nav.settings).toBe("Configuración");
  });

  it("ignores unknown values and look-alike cookie names", () => {
    expect(requestT(req("pp-locale=xx")).locale).toBe("en");
    expect(requestT(req("xpp-locale=de")).locale).toBe("en");
  });
});

describe("localeFromSettings", () => {
  it("reads a stored locale from profiles.settings", () => {
    expect(localeFromSettings({ locale: "de", interested_in: "pro" })).toBe("de");
  });

  it("ignores anything that isn't a known locale on a plain object", () => {
    expect(localeFromSettings(null)).toBeNull();
    expect(localeFromSettings([])).toBeNull();
    expect(localeFromSettings({ locale: "klingon" })).toBeNull();
  });
});

describe("messagesFor", () => {
  it("serves the German dictionary for de", () => {
    expect(messagesFor("de")).toBe(de);
  });
});

// English is the default for everyone who has not chosen a language. Accounts from when the app started in German keep
// German instead of suddenly seeing English after the switch. A chosen language takes precedence.
describe("defaultLocaleFor", () => {
  it("gives accounts from before the switch German and newer ones English", () => {
    expect(ENGLISH_DEFAULT_SINCE).toBe("2026-12-01T00:00:00Z");
    expect(defaultLocaleFor("2026-10-15T12:34:56.789012+00:00")).toBe("de");
    expect(defaultLocaleFor("2026-11-30T23:59:59Z")).toBe("de");
    expect(defaultLocaleFor("2026-12-01T00:00:00Z")).toBe("en");
    expect(defaultLocaleFor("2027-01-02T08:00:00.000Z")).toBe("en");
  });

  it("falls back to English when the date is missing or unreadable", () => {
    expect(defaultLocaleFor(undefined)).toBe("en");
    expect(defaultLocaleFor(null)).toBe("en");
    expect(defaultLocaleFor("")).toBe("en");
    expect(defaultLocaleFor("kein Datum")).toBe("en");
  });
});

describe("getLocale", () => {
  it("prefers the cookie, then the profile, then the account's default", async () => {
    cookieJar.value = "fr";
    expect(await getLocale()).toBe("fr");

    cookieJar.value = undefined;
    session.getSessionProfile.mockResolvedValueOnce({ settings: { locale: "it" } });
    session.getSessionUser.mockResolvedValueOnce({ created_at: "2026-10-01T00:00:00Z" });
    expect(await getLocale()).toBe("it");

    session.getSessionProfile.mockResolvedValueOnce({ settings: {} });
    session.getSessionUser.mockResolvedValueOnce({ created_at: "2026-10-01T00:00:00Z" });
    expect(await getLocale()).toBe("de");

    session.getSessionProfile.mockResolvedValueOnce({ settings: {} });
    session.getSessionUser.mockResolvedValueOnce({ created_at: "2026-12-05T00:00:00Z" });
    expect(await getLocale()).toBe("en");
  });
});
