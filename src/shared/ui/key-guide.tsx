"use client";

import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { useT } from "@/shared/i18n/provider";

// The address and the button name stand in Google's own guide (ai.google.dev/gemini-api/docs/api-key): aistudio.google.com/apikey,
// there "Create API key". If Google changes one of them, this guide is wrong, so on complaints look there first.
const AI_STUDIO_URL = "https://aistudio.google.com/apikey";
// The data use in the free access stands in the Gemini API terms: outside the EU, Switzerland and the UK Google may use the free
// access's inputs to improve its products; there the rules of the paid services also apply to the free access.
const GEMINI_TERMS_URL = "https://ai.google.dev/gemini-api/terms";

/**
 * The guide to a free Gemini key. Free chats only with an own key, and whoever comes here usually has a ChatGPT or Claude
 * subscription but no API key. The way there was guesswork. Three steps, the third is pasting: in the chat the field stands right
 * below it (`field`), in the settings it already stands above.
 */
export function KeyGuide({ field }: { field?: ReactNode }) {
  const t = useT();
  return (
    <div>
      <ol className="space-y-2.5 text-[13px] leading-relaxed text-secondary">
        <Step n={1}>
          <span>{t.keyGuide.step1}</span>{" "}
          <a
            href={AI_STUDIO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-accent-text underline underline-offset-2 hover:text-foreground"
          >
            {t.keyGuide.step1Link}
            <ExternalLink className="h-3 w-3" aria-hidden />
            <span className="sr-only">{t.common.opensInNewTab}</span>
          </a>
        </Step>
        <Step n={2}>{t.keyGuide.step2}</Step>
        <Step n={3}>
          <span>{field ? t.keyGuide.step3Here : t.keyGuide.step3Above}</span>
          {field && <div className="mt-2">{field}</div>}
        </Step>
      </ol>

      <div className="mt-3 space-y-1.5 text-[12px] leading-relaxed text-tertiary">
        <p>{t.keyGuide.limits}</p>
        <p>
          {t.keyGuide.privacy}{" "}
          <a
            href={GEMINI_TERMS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            {t.keyGuide.privacyLink}
            <span className="sr-only">{t.common.opensInNewTab}</span>
          </a>
        </p>
      </div>
    </div>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span
        aria-hidden
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[12px] font-medium text-accent-text"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
