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
    // The German spelling doesn't count: the legal texts and with them the date are English.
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

  // Boundary values: the last day of every month is a date, the day after it is not.
  it.each([
    ["January", "01", 31], ["February", "02", 28], ["March", "03", 31], ["April", "04", 30],
    ["May", "05", 31], ["June", "06", 30], ["July", "07", 31], ["August", "08", 31],
    ["September", "09", 30], ["October", "10", 31], ["November", "11", 30], ["December", "12", 31],
  ])("%s ends on its last day", (name, month, last) => {
    expect(isoFromEnglishDate(`1 ${name} 2027`)).toBe(`2027-${month}-01`);
    expect(isoFromEnglishDate(`${last} ${name} 2027`)).toBe(`2027-${month}-${last}`);
    expect(isoFromEnglishDate(`${last + 1} ${name} 2027`)).toBeUndefined();
  });

  it("February has 29 days in a leap year, not 30", () => {
    expect(isoFromEnglishDate("30 February 2028")).toBeUndefined();
  });
});
