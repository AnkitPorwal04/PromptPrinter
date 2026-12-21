import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// `intlTag`: the app passes the active language's tag (LOCALE_TAGS in shared/i18n/locales.ts). Without it de-CH applies.
export function formatDate(
  iso: string | Date,
  opts?: Intl.DateTimeFormatOptions,
  intlTag = "de-CH"
) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(intlTag, {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...opts,
  }).format(d);
}

// Intl.RelativeTimeFormat instead of hand-written German endings: in German (de-CH, "short") it delivers exactly the earlier
// texts ("vor 5 Min.", "vor 2 Std.", "vor 1 Tag", "vor 3 Tagen"), and every other language gets its own grammar for free. Only
// "gerade eben" comes from the caller, Intl has only a stiff "jetzt" for it.
export function relativeTime(iso: string | Date, intlTag = "de-CH", justNow = "gerade eben") {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return justNow;
  const rtf = new Intl.RelativeTimeFormat(intlTag, { style: "short", numeric: "always" });
  if (diff < 3600) return rtf.format(-Math.floor(diff / 60), "minute");
  if (diff < 86400) return rtf.format(-Math.floor(diff / 3600), "hour");
  if (diff < 604800) return rtf.format(-Math.floor(diff / 86400), "day");
  return formatDate(d, undefined, intlTag);
}

export function downloadFile(filename: string, content: string, mime = "text/plain") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * "900 B", "820 KB", "1,4 MB". `intlTag` is the BCP-47 tag of the app language (LOCALE_TAGS[locale].intl) so the decimal sign
 * matches the language. No default: whoever shows a size names the language.
 *
 * The next unit applies as soon as the rounded number would reach 1024, not only from 1024 of the smaller unit: 1'048'064 bytes are
 * 1023.5 KB and stand as "1 MB", never as "1024 KB".
 */
export function formatBytes(bytes: number, intlTag: string): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (Math.round(kb) < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (Math.round(mb) < 1024) return `${sizeNumber(mb, intlTag)} MB`;
  return `${sizeNumber(mb / 1024, intlTag)} GB`;
}

/** The number before MB and GB: under 10 with one decimal place, from 10 whole, without thousands separators as with B and KB. */
function sizeNumber(value: number, intlTag: string): string {
  return value.toLocaleString(intlTag, { maximumFractionDigits: value >= 10 ? 0 : 1, useGrouping: false });
}

/**
 * A UUID v4, real or self-built.
 *
 * `crypto.randomUUID()` requires a secure context (https or localhost). Over bare http to a LAN IP, the usual way to test on a
 * phone, it is missing, and a direct call would throw when sending a message and uploading a file. `crypto.getRandomValues()`
 * exists everywhere, the substitute builds a real UUID v4 from it (RFC 4122 §4.4: version bits 4, variant bits 10xx). The shape
 * matters: project-files.tsx writes the value into a `uuid primary key` column.
 */
export function randomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Builds `hsl(var(--x) / alpha)` from the name of a design variable (globals.css gives every one as a bare triple "H S% L%", such
 * as `--accent`).
 *
 * Components pass the variable name instead of a fixed colour value so the colour follows the theme: in dark mode `--accent` has a
 * different value.
 */
export function hslVar(cssVar: string, alpha?: number): string {
  return alpha === undefined ? `hsl(var(${cssVar}))` : `hsl(var(${cssVar}) / ${alpha})`;
}
