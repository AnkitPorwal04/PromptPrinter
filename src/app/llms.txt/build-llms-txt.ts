import { COMPARISONS, comparisonHref } from "@/features/marketing/lib/comparisons";
import { TASK_GUIDES, taskGuideHref } from "@/features/marketing/lib/task-guides";
import { GUIDE_CHAPTERS, GUIDE_PATH, guideHref } from "@/features/marketing/lib/guide-nav";
import { DOCS_ORDER, docHref } from "@/shared/lib/docs-nav";
import { FREE_TRIAL } from "@/shared/lib/plans";
import { LEGAL } from "@/shared/lib/legal";
import { REPO_URL, SELF_HOSTING_DOC_PATH } from "@/features/marketing/lib/open-source";
import { siteUrl } from "@/shared/lib/site-url";

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
/** The number word at the start of a sentence, so the number doesn't drift from the list when an entry is added. */
export const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);

// llms.txt (llmstxt.org): a plain-Markdown briefing for AI agents and
// generative engines (ChatGPT, Perplexity, Claude, Google AI Overviews, …)
// that land here trying to answer a question about the product — the same
// job robots.txt does for crawlers and sitemap.xml does for indexers, but
// aimed at something that reads prose instead of following links. Every fact
// below is pulled from the same source the rest of the site already reads
// from (DOCS_ORDER, FREE_TRIAL, LEGAL) rather than restated by hand, so this
// can't drift into claiming something the product doesn't do.
//
// Lives in its own module, not route.ts: Next's App Router type-checks a
// route.ts file against a fixed export list (GET/POST/…, a handful of config
// exports), and rejects any other export at build time.
export function buildLlmsTxt(): string {
  const base = siteUrl();

  const docs = DOCS_ORDER.map(
    (doc) => `- [${doc.title}](${base}${docHref(doc.slug)}): ${doc.summary}`
  ).join("\n");

  const comparisons = COMPARISONS.map(
    (comparison) =>
      `- [${comparison.question}](${base}${comparisonHref(comparison.slug)}): ${comparison.summary}`
  ).join("\n");

  const taskGuides = TASK_GUIDES.map(
    (guide) => `- [${guide.question}](${base}${taskGuideHref(guide.slug)}): ${guide.summary}`
  ).join("\n");

  const guideChapters = GUIDE_CHAPTERS.map(
    (chapter) => `- [${chapter.title}](${base}${guideHref(chapter.slug)}): ${chapter.summary}`
  ).join("\n");

  return `# PromptPrinter

> An AI chat that asks until it's clear what you need, then gives you the finished prompt, for any AI and any task.

PromptPrinter is for anyone who wants to use an AI for something and needs a good prompt for it, whether for a document, a website, a database or a security review. Before the prompt is written, the chat assistant Finn asks one bundled question about what matters for the task, then delivers the finished prompt, which works in any AI and can be tailored to a specific one on request. The website is in English. The app is available in English, German, French, Italian and Spanish, and Finn answers in the language you write in. A solo project by ${LEGAL.operator}, ${LEGAL.postalCity}, ${LEGAL.country}.

## Cost
PromptPrinter is free and open source; there is no paid plan. In the browser, the first ${numberWord(FREE_TRIAL.prompts).toLowerCase()} prompts are free without your own key. After that you chat with your own AI key (Anthropic, OpenAI, Gemini or another OpenAI-compatible provider; a Gemini key is free). Self-hosting and licence: see the section "Open source" below.

## Pages
- [Home](${base}/): How PromptPrinter works, in three steps
- [Open source](${base}/open-source): What PromptPrinter costs (nothing), how to run it yourself and the licence of the code
- [Skill](${base}/skill): The /pp skill for coding agents, to download
- [CLI](${base}/terminal): Finn in the terminal, with the same account as in the browser or without an account on a free model (\`--local\`)
- [MCP](${base}/mcp): The MCP server an agent uses to get a prompt from Finn
- [About](${base}/about): Who is behind it and what is promised
- [Contact](${base}/contact): Report a bug, ask a question

## Open source
PromptPrinter is open source under the MIT License (the name, the logo and Finn's pictures are excluded); the code is on GitHub: ${REPO_URL}. The web app can be self-hosted, with a free model through Ollama or any server with OpenAI's chat interface; the terminal app runs entirely without an account using \`--local\`.
- [Self-hosting](${base}${SELF_HOSTING_DOC_PATH}): the steps in short

## Documentation
${docs}

## Prompting guide
- [Prompt engineering guide](${base}${GUIDE_PATH}): how to write good prompts yourself, with sources from the model providers
${guideChapters}

## Comparisons
- [Comparisons and alternatives](${base}/compare): ${numberWord(COMPARISONS.length)} ways to a prompt compared, including the cases where PromptPrinter is not the best choice
${comparisons}

## Tasks
- [What an AI needs to know for your task](${base}/tasks): ${numberWord(TASK_GUIDES.length)} tasks, each with the details that change the result and an example prompt written by hand following Finn's rules
${taskGuides}

## Legal
- [Legal notice](${base}/legal-notice)
- [Privacy policy](${base}/privacy)
- [Cookie policy](${base}/cookies)
- [Terms of service](${base}/terms)
- [Acceptable use policy](${base}/acceptable-use)
`;
}
