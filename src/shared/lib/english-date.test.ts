import { describe, expect, it } from "vitest";
import { isoFromEnglishDate } from "./english-date";

describe("isoFromEnglishDate", () => {
  it("wandelt ein britisch ausgeschriebenes Datum in ISO um", () => {
    expect(isoFromEnglishDate("25 November 2026")).toBe("2026-11-25");
    expect(isoFromEnglishDate("1 March 2027")).toBe("2027-03-01");
    expect(isoFromEnglishDate("31 December 2026")).toBe("2026-12-31");
    expect(isoFromEnglishDate(" 9 May 2026 ")).toBe("2026-05-09");
  });

  it("gibt bei einem anderen Format undefined zurück statt eines falschen Datums", () => {
    // Die deutsche Schreibweise zählt nicht: die Rechtstexte und mit ihnen das Datum sind englisch.
    expect(isoFromEnglishDate("25. November 2026")).toBeUndefined();
    expect(isoFromEnglishDate("17. Oktober 2026")).toBeUndefined();
    expect(isoFromEnglishDate("November 25, 2026")).toBeUndefined();
    expect(isoFromEnglishDate("November 2026")).toBeUndefined();
    expect(isoFromEnglishDate("25 november 2026")).toBeUndefined();
    expect(isoFromEnglishDate("25 Novembre 2026")).toBeUndefined();
    expect(isoFromEnglishDate("2026-11-25")).toBeUndefined();
    expect(isoFromEnglishDate("")).toBeUndefined();
  });

  it("nimmt keinen Tag ausserhalb des Monatsrasters", () => {
    expect(isoFromEnglishDate("0 November 2026")).toBeUndefined();
    expect(isoFromEnglishDate("32 November 2026")).toBeUndefined();
    expect(isoFromEnglishDate("31 February 2026")).toBeUndefined();
    expect(isoFromEnglishDate("31 April 2026")).toBeUndefined();
    expect(isoFromEnglishDate("29 February 2027")).toBeUndefined();
    expect(isoFromEnglishDate("29 February 1900")).toBeUndefined();
    expect(isoFromEnglishDate("29 February 2100")).toBeUndefined();
  });

  it("accepts valid month ends and leap days", () => {
    expect(isoFromEnglishDate("28 February 2027")).toBe("2027-02-28");
    expect(isoFromEnglishDate("29 February 2028")).toBe("2028-02-29");
    expect(isoFromEnglishDate("29 February 2000")).toBe("2000-02-29");
    expect(isoFromEnglishDate("30 April 2026")).toBe("2026-04-30");
    expect(isoFromEnglishDate("31 May 2026")).toBe("2026-05-31");
  });
});
