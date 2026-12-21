import { Fragment } from "react";
import type { Metadata } from "next";
import { LegalShell } from "@/features/marketing/components/legal-shell";
import { FIRST_PARTY_STORAGE } from "@/features/marketing/lib/cookie-inventory";
import { LEGAL } from "@/shared/lib/legal";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Cookie policy",
  description:
    "Which cookies and browser storage PromptPrinter uses, what for and for how long, and why there is no cookie banner.",
  path: "/cookies",
});

// The single entries come from cookie-inventory.ts, not from this file: a guard (tests/guards/cookie-inventory.test.ts) checks
// there that every cookie the code writes also appears here.
export default function CookiesPage() {
  return (
    <LegalShell
      badge="Legal"
      title="Cookie policy"
      intro="In short: only strictly necessary cookies, no tracking, no advertising. That's why there is no cookie banner either."
      updated={LEGAL.lastUpdated}
    >
      <h2>1. The key points</h2>
      <p>
        We only use cookies and browser storage that are technically necessary to run PromptPrinter:
        so that you stay signed in, so that your interface settings are kept, and so that the
        sign-in forms are protected against automated access. There are{" "}
        <strong>no analytics, tracking or advertising cookies</strong>, and we do not include any
        third parties for advertising or tracking. The only thing we measure is how fast the pages
        load (see section 3), also without cookies and without storing anything in your browser.
      </p>
      <p>
        If you only visit the public pages, such as the home page, the help and the legal texts, we
        store nothing in your browser. The entries below are only created when you sign in or in the
        app itself.
      </p>

      <h2>2. What we store in your browser</h2>
      {FIRST_PARTY_STORAGE.map((entry) => (
        <Fragment key={entry.name}>
          <h3>
            <code>{entry.name}</code>
          </h3>
          <ul>
            <li>
              <strong>Type:</strong> {entry.kind}, set by {entry.setBy}
            </li>
            <li>
              <strong>Purpose:</strong> {entry.purpose}
            </li>
            <li>
              <strong>When:</strong> {entry.when}
            </li>
            <li>
              <strong>Storage period:</strong> {entry.duration}
            </li>
          </ul>
        </Fragment>
      ))}

      <h2>3. Third-party services</h2>
      <h3>Vercel Speed Insights (measuring loading speed)</h3>
      <p>
        On every page, including the public ones, a small script measures how quickly the page
        loaded for you and reports the measurements to Vercel, our hosting provider. The script is
        served from our own address. It sets no cookies and stores nothing in your browser. It
        reports the page visited (without anything after a question mark and with identifiers
        shortened), network speed, browser, device type, operating system, country and the
        measurement itself. According to Vercel, this data is not linked to any individual person or
        IP address. Details are in the <a href="/privacy">privacy policy</a>.
      </p>
      <h3>Cloudflare Turnstile (protection against bots)</h3>
      <p>
        On the forms for signing in, signing up, resetting your password and contacting us,
        Cloudflare&apos;s captcha “Turnstile” checks whether a human or a program is submitting the
        form. For this, your browser loads a script from Cloudflare that briefly analyses technical
        characteristics of your browser. According to Cloudflare, Turnstile does not set any cookies
        in its default setting. The sole purpose is to protect these forms against automated access.
      </p>

      <h2>4. Why there is no cookie banner</h2>
      <p>
        Neither Swiss law nor EU law requires consent for cookies without which a service you have
        expressly asked for cannot work. The Swiss Telecommunications Act (Art. 45c) requires us to
        inform you about this storage and its purpose and to tell you how you can refuse it. That is
        exactly what this page is for. Should we ever want to use cookies that are not strictly
        necessary, we will ask for your permission first.
      </p>

      <h2>5. How to refuse or delete cookies</h2>
      <p>
        You can block or delete cookies and local storage at any time in your browser&apos;s
        settings. Please note: without the sign-in cookies, you cannot sign in, and without the
        stored settings, the interface always starts in its default view. When you sign out, we
        remove the sign-in cookies ourselves.
      </p>

      <h2>6. More information</h2>
      <p>
        How we process personal data overall is described in the{" "}
        <a href="/privacy">privacy policy</a>. We answer questions at{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.
      </p>
    </LegalShell>
  );
}
