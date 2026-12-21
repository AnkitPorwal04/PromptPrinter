// The comparison pages under /compare, in ONE place: the overview, every single page, the sitemap and llms.txt read this array.
//
// Rules for the content:
// 1. The comparison is with a WAY OF WORKING, not with a single product. About ChatGPT, Claude or Gemini only what holds for the
//    whole kind and doesn't change with the next update is said here. Prices, limits and features of foreign products don't belong
//    here: they age, and a wrong statement about a competitor is unfair comparative advertising (Switzerland: Art. 3(1)(e) UWG).
// 2. Every page says when the OTHER way is the better one. That is the same promise as on /about ("I tell you what it can't do").
// 3. About PromptPrinter only what the code holds is said. PromptPrinter costs nothing, so no price and no plan stand here
//    (PRICE_ROW below).
//
// All texts are plain strings, no JSX: the same questions and answers go to search engines as FAQPage JSON-LD, and that must be
// literally what stands on the page.

export type ComparisonRow = {
  topic: string;
  promptprinter: string;
  other: string;
};

export type ComparisonSection = {
  question: string;
  paragraphs: string[];
};

export type Comparison = {
  slug: string;
  /** ISO date on which this address was first reachable (datePublished). */
  published: string;
  /** The question, as h1 and as page title. */
  question: string;
  /** Short form for overview, breadcrumb and llms.txt. */
  label: string;
  /** Meta description and teaser on the overview. */
  summary: string;
  /** The answer in three sentences, directly below the h1. */
  answer: string;
  /** Column head of the alternative in the table. */
  other: string;
  rows: ComparisonRow[];
  sections: ComparisonSection[];
  /** Matching help articles and pages, linked at the end. */
  related: { href: string; label: string }[];
};

/** When the comparisons were last checked in content. */
export const COMPARISONS_UPDATED = "2026-11-30";

/** The "Cost" row in every table, in one place, so the comparisons say the same as /open-source. */
const PRICE_ROW = "Free and open source: three prompts free, then with your own API key";

export const COMPARISONS: Comparison[] = [
  {
    slug: "ask-chatgpt-or-claude-directly",
    published: "2026-10-01",
    question: "PromptPrinter or ask ChatGPT directly?",
    label: "Ask ChatGPT or Claude directly",
    summary:
      "When a general AI chat is enough for your prompt, and when PromptPrinter's one bundled question is worth it.",
    answer:
      "A general AI chat like ChatGPT or Claude writes you a prompt if you ask it to. Whether it asks you anything first depends on how you ask. PromptPrinter is set up for exactly this one job: Finn first asks one bundled question about whatever your task would otherwise be missing, then delivers a prompt that stands on its own.",
    other: "General AI chat",
    rows: [
      {
        topic: "Question before the prompt",
        promptprinter: "On its own, in one bundled message, only about what matters for your task",
        other: "If you ask for it, or if the model asks on its own",
      },
      {
        topic: "Missing details",
        promptprinter: "A visible gap like [your value] instead of a made-up assumption",
        other: "Depends on the model and on your instructions",
      },
      {
        topic: "Shape of the result",
        promptprinter: "One prompt in a code block, written out in full again after every change",
        other: "Whatever you ask for",
      },
      {
        topic: "Knowledge of your project",
        promptprinter:
          "Projects with instructions, files and memory that every chat in the project knows",
        other: "Depending on the product, its own project and memory features",
      },
      {
        topic: "Built for",
        promptprinter: "Prompts for any task and any AI: texts, websites, databases, security reviews and more",
        other: "Everything: writing, research, code, prompts",
      },
      {
        topic: "Cost",
        promptprinter: PRICE_ROW,
        other: "Free or by subscription, depending on the provider",
      },
    ],
    sections: [
      {
        question: "When is ChatGPT or Claude enough?",
        paragraphs: [
          "If you already know which details a good prompt for your task needs, a general AI chat gets you to the same place. Ask it explicitly to check with you before it writes, and tell it what the prompt is for.",
          "For a single small prompt, that's the shortest route, especially if you already have a subscription there.",
        ],
      },
      {
        question: "When is PromptPrinter worth it?",
        paragraphs: [
          "When you don't want to think about what's missing yourself every time. Finn asks the questions that matter for your task on his own, before you spend time on fixes.",
          "If you work on the same thing for longer, a project remembers your context and your rules. You don't explain them again in every chat.",
        ],
      },
      {
        question: "Can I use both together?",
        paragraphs: [
          "Yes. With your own API key from Anthropic, OpenAI or Google, PromptPrinter runs on that provider's model, and PromptPrinter itself costs you nothing.",
          "A ChatGPT or Claude subscription isn't an API key, though. You get the key from the provider separately and pay there for what you use.",
        ],
      },
      {
        question: "What can't PromptPrinter do?",
        paragraphs: [
          "It isn't a general assistant. It doesn't do the task itself: it doesn't write the finished text, build an app or run code. It gives you the prompt you use to start the task in the AI of your choice.",
        ],
      },
    ],
    related: [
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/api-keys", label: "Your own API keys" },
      { href: "/open-source", label: "Free and open source" },
    ],
  },
  {
    slug: "prompt-templates",
    published: "2026-10-01",
    question: "PromptPrinter or prompt templates?",
    label: "Prompt templates",
    summary:
      "Templates are quick and usually free, but they don't fit any idea exactly. When a template is enough and when a question first gets you further.",
    answer:
      "A prompt template is a fill-in-the-blanks text: you put in your details and copy the result. That's quick and usually costs nothing. PromptPrinter works the other way round: Finn asks what your idea is missing and then writes the prompt.",
    other: "Prompt template",
    rows: [
      {
        topic: "Starting point",
        promptprinter: "Your idea in your own words",
        other: "A ready-made text with placeholders",
      },
      {
        topic: "Who notices what's missing",
        promptprinter: "Finn, he asks in one bundled question",
        other: "You do, the template doesn't ask back",
      },
      {
        topic: "Tailored to your AI",
        promptprinter: "To the AI you name in the chat, otherwise written so it works anywhere",
        other: "Only if the template was written for that AI",
      },
      {
        topic: "Changes",
        promptprinter: "In the chat, you get the whole prompt again each time",
        other: "By hand in the text",
      },
      {
        topic: "Speed",
        promptprinter: "One question, then the prompt",
        other: "Instant",
      },
      {
        topic: "Cost",
        promptprinter: PRICE_ROW,
        other: "Usually free",
      },
    ],
    sections: [
      {
        question: "When is a template enough?",
        paragraphs: [
          "For tasks that always look the same: a standard letter, a summary in a fixed pattern, a prompt for tracking down a bug.",
          "If you can fill in the blanks confidently and know what the template leaves out, it's the fastest way.",
        ],
      },
      {
        question: "When does asking first get you further?",
        paragraphs: [
          "As soon as your task doesn't fit the template's pattern. A template doesn't know your case and doesn't ask what's different for you.",
          "Whatever it doesn't ask about, the AI decides for you later. A wrong assumption costs you a round of corrections.",
        ],
      },
      {
        question: "Can I use my own template in PromptPrinter?",
        paragraphs: [
          "Yes. Create a project and write your fixed rules into its instructions, for example language, tone and set requirements. Every chat in the project sticks to them.",
          "Save the prompts that worked in the project and bring them back later.",
        ],
      },
    ],
    related: [
      { href: "/docs/projects", label: "Projects as a workspace" },
      { href: "/docs/saved-prompts", label: "Saving prompts" },
      { href: "/docs/the-finished-prompt", label: "The finished prompt" },
    ],
  },
  {
    slug: "type-straight-into-the-ai",
    published: "2026-10-11",
    question: "Type straight into the AI, or PromptPrinter first?",
    label: "Type straight into the AI",
    summary:
      "What happens when you type your task into an AI without preparing it, and when the step before is worth it.",
    answer:
      "You can type your task straight into an AI, and for small, clear requests that's the right way. With a bigger task, though, the AI works with what's in the prompt and fills the gaps with its own assumptions. PromptPrinter adds a step before that: clarify first, then let the AI work.",
    other: "Straight into the AI",
    rows: [
      {
        topic: "First step",
        promptprinter: "One bundled question about what's missing",
        other: "The AI starts with what's in the prompt",
      },
      {
        topic: "Missing details",
        promptprinter: "Asked for first or marked as a gap",
        other: "Filled with assumptions",
      },
      {
        topic: "What a correction costs",
        promptprinter: "One more chat reply",
        other: "Another round in the AI, using credits or requests depending on the tool and plan",
      },
      {
        topic: "Result",
        promptprinter: "A prompt as text, not yet the task itself",
        other: "The result itself: a text, a page, code",
      },
      {
        topic: "Small, clear request",
        promptprinter: "No advantage",
        other: "Fastest straight in the AI",
      },
    ],
    sections: [
      {
        question: "When am I better off typing straight into the AI?",
        paragraphs: [
          "For small, clear requests: a question, a rewording, a bug in one line. There, a detour costs more than it brings.",
          "If your AI has its own planning or clarifying mode, that covers part of the groundwork too.",
        ],
      },
      {
        question: "When is the step before worth it?",
        paragraphs: [
          "For bigger tasks you can't explain in one sentence: a longer text, a database, a security review, a new project. There, the details in the prompt decide the result, and the AI fills whatever is missing with its own assumptions.",
          "Finn asks for these details before the AI decides them for you.",
        ],
      },
      {
        question: "Does it really save time?",
        paragraphs: [
          "That depends on your task, there's no guarantee. The maths behind it is simple: a question in PromptPrinter costs one chat reply, a round of corrections in the AI costs time and, depending on the tool, credits or requests.",
          "The more your first prompt leaves open, the more of those rounds you need.",
        ],
      },
      {
        question: "Which AI does this work with?",
        paragraphs: [
          "Any that takes a text prompt, whether it's a chat, an image tool or a coding tool. If you tell Finn in the chat which AI the prompt is for, he tailors it to that AI. If you don't say, he writes it so it works anywhere.",
        ],
      },
    ],
    related: [
      { href: "/docs/getting-started", label: "Getting started" },
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/plans-and-limits", label: "Plans and limits" },
    ],
  },
  {
    slug: "prompt-improver",
    published: "2026-11-01",
    question: "Use a prompt improver, or clarify with PromptPrinter first?",
    label: "Use a prompt improver",
    summary:
      "A prompt improver rewords what you've already written. It can't add details that are missing from the prompt. When each way fits.",
    answer:
      "A prompt improver takes the prompt you've already written and rewords it better. That's quick, and enough if nothing is missing from the content. PromptPrinter adds a step before that: Finn asks what your task is missing and only then writes the prompt.",
    other: "Prompt improver",
    rows: [
      {
        topic: "Starting point",
        promptprinter: "Your idea in your own words, even a rough one",
        other: "A prompt you've already written",
      },
      {
        topic: "What gets added",
        promptprinter: "Details your task is missing, which Finn asks you for",
        other: "Better wording and structure for what's already there",
      },
      {
        topic: "Missing details",
        promptprinter: "A visible gap like [your value] instead of a made-up assumption",
        other: "Depends on the tool: often filled with assumptions, or left open",
      },
      {
        topic: "Effort",
        promptprinter: "One bundled question, then the prompt",
        other: "Paste it in once and read the result",
      },
      {
        topic: "Changes afterwards",
        promptprinter: "In the chat, you get the whole prompt again each time",
        other: "Paste it in again or edit by hand",
      },
      {
        topic: "A prompt whose content is already complete",
        promptprinter: "No advantage, you already have the details",
        other: "Fastest, only the wording is left",
      },
      {
        topic: "Cost",
        promptprinter: PRICE_ROW,
        other: "Free or by subscription, depending on the tool",
      },
    ],
    sections: [
      {
        question: "When is a prompt improver enough?",
        paragraphs: [
          "When your prompt's content is already complete. You know who will read the result and what tone and length you need, and only the wording is missing. Then a rewording is the shortest route.",
          "For a short, one-off prompt, the detour through a question isn't worth it either.",
        ],
      },
      {
        question: "What can't a rewording add?",
        paragraphs: [
          "Details that aren't in the prompt. An improver works with what you paste in: it doesn't know who is meant to read the letter, by when you want a reply or which system the database should run on. It can improve the wording and structure, but whatever is missing it usually fills in with an assumption.",
          "That's exactly where the question comes in. Finn first asks what your task would be missing, and leaves a visible gap like [your value] if you don't know something.",
        ],
      },
      {
        question: "Can PromptPrinter sharpen a prompt I already have?",
        paragraphs: [
          "Yes. You can paste a prompt you already have into the chat and say what should be better. As with every change, you get the whole revised prompt back, not just the parts that changed.",
          "Whether Finn asks you something first depends on what your prompt is missing.",
        ],
      },
    ],
    related: [
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/the-finished-prompt", label: "The finished prompt" },
    ],
  },
];

export function comparisonHref(slug: string): string {
  return `/compare/${slug}`;
}

export function comparisonBySlug(slug: string): Comparison | undefined {
  return COMPARISONS.find((comparison) => comparison.slug === slug);
}
