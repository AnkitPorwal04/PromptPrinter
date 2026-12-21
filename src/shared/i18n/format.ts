import { createElement, Fragment, type ReactNode } from "react";
import { LOCALE_TAGS, type Locale } from "@/shared/i18n/locales";

type Vars = Record<string, string | number>;

/**
 * Inserts values into a text: `fmt("Hallo {name}", { name: "Finn" })`. Unknown placeholders stay instead of silently
 * disappearing, so a forgotten value stands out on screen.
 */
export function fmt(template: string, vars: Vars = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match
  );
}

/** A text with singular and plural, `{count}` is inserted. */
export type PluralText = { one: string; other: string };

/**
 * Picks singular or plural by the language's rules (Intl.PluralRules). French, Italian and Spanish also know "many" for large
 * numbers; it falls back to "other" here, which is the right form in all five languages.
 */
export function plural(text: PluralText, count: number, locale: Locale, vars: Vars = {}): string {
  const rule = new Intl.PluralRules(LOCALE_TAGS[locale].intl).select(count);
  const template = rule === "one" ? text.one : text.other;
  return fmt(template, { count, ...vars });
}

/**
 * Like fmt(), but placeholders may be React nodes, such as a bold title or a link in the middle of a sentence:
 * `rich("„{title}“ löschen?", { title: <strong>{name}</strong> })`. That way the whole sentence stays in one dictionary entry and
 * each language can decide the order itself, instead of the code gluing sentence parts together.
 */
export function rich(template: string, vars: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/g).map((part, i) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return createElement(Fragment, { key: i }, key && key in vars ? vars[key] : part);
  });
}
