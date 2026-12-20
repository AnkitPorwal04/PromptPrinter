// Single source of truth for the docs section: the sidebar, the index page's
// listing, the prev/next footer on each article and the sitemap all read this
// one array, so a new article is added in exactly one place.
//
// Die Reihenfolge ist ein bewusster Leseweg (Basics → Projects → Keys and plans → Account → Open source), kein
// alphabetisches Register: die Hilfe soll sich am ersten Tag von vorne nach hinten lesen lassen, und der Fuss jedes
// Artikels führt zum nächsten. Die Schrittnummern der Oberfläche leiten sich aus dieser Reihenfolge ab.

export type DocArticle = {
  slug: string;
  title: string;
  /** One-line summary, shown on the index page and as the meta description. */
  summary: string;
  /**
   * ISO date (YYYY-MM-DD) of the last change to the article's TEXT. Shown in
   * the byline and sent as `dateModified` in the article's JSON-LD. Bump it
   * when you change what the article says, not for a refactor or a metadata
   * edit: a date that moves without the text moving teaches readers and
   * search engines to ignore it.
   */
  updated: string;
  /** Erscheinungsdatum, wenn der Artikel später als die Hilfe dazukam (erster Commit der Seite); sonst DOCS_PUBLISHED. */
  published?: string;
};

/** When the docs section first went live (first commit of the articles). */
export const DOCS_PUBLISHED = "2026-07-25";

/** Wann dieser Artikel erschien: sein eigenes Datum oder das der Hilfe. */
export const docPublished = (doc: DocArticle) => doc.published ?? DOCS_PUBLISHED;

export type DocGroup = {
  title: string;
  articles: DocArticle[];
};

export const DOCS_GROUPS: DocGroup[] = [
  {
    // Nicht "Getting started": so heisst der erste Artikel, und ein Gruppenname, der einen Artikel doppelt, sagt nichts.
    title: "Basics",
    articles: [
      {
        slug: "getting-started",
        title: "Getting started",
        summary:
          "Create an account, open your first chat and have your first finished prompt in hand within a few minutes.",
        updated: "2026-11-30",
      },
      {
        slug: "chat-with-finn",
        title: "Chat with Finn",
        summary:
          "Why Finn asks first instead of delivering straight away, and the quickest way to answer his question.",
        updated: "2026-11-30",
      },
      {
        slug: "the-finished-prompt",
        title: "The finished prompt",
        summary:
          "Copy, export, refine: what the prompt contains and how to change it without starting over.",
        updated: "2026-11-30",
      },
    ],
  },
  {
    title: "Projects",
    articles: [
      {
        slug: "projects",
        title: "Projects as a workspace",
        summary:
          "When you work on something for longer, a project keeps instructions, structure and several chats together.",
        updated: "2026-11-30",
      },
      {
        slug: "files",
        title: "Files in a project",
        summary:
          "Upload notes, schemas or exports so that Finn knows your context without you typing it out.",
        updated: "2026-11-30",
      },
      {
        slug: "saved-prompts",
        title: "Saving prompts",
        summary:
          "One click puts a good prompt in Saved prompts: find it again, fill it in, develop it in versions, export it.",
        updated: "2026-11-30",
      },
    ],
  },
  {
    title: "Keys and plans",
    articles: [
      {
        slug: "api-keys",
        title: "Your own API keys",
        summary:
          "Add your own Anthropic, OpenAI, Gemini or OpenAI-compatible key and pay for usage directly through your own account.",
        updated: "2026-11-30",
      },
      {
        slug: "plans-and-limits",
        title: "Plans and limits",
        summary:
          "What PromptPrinter costs (nothing), how the three free prompts are counted and which limits remain even with your own key.",
        updated: "2026-11-30",
      },
    ],
  },
  {
    title: "Account",
    articles: [
      {
        slug: "account-and-data",
        title: "Account and data",
        summary:
          "Changing your password or email address, the second factor, ways to sign in, what is stored, how to download your data and how to delete your account completely.",
        updated: "2026-12-20",
      },
      {
        slug: "terminal-and-mcp",
        title: "Terminal and MCP",
        published: "2026-10-29",
        summary:
          "The terminal app: sign in with a code instead of a password, write prompts with /pp, hand them to Claude Code or Claude Desktop over MCP and sign out again.",
        updated: "2026-11-30",
      },
      {
        slug: "keyboard-shortcuts",
        title: "Keyboard shortcuts",
        summary:
          "The handful of keyboard shortcuts that get you through chats, projects and search without a mouse.",
        updated: "2026-11-30",
      },
    ],
  },
  {
    title: "Open source",
    articles: [
      {
        slug: "self-hosting",
        title: "Self-hosting",
        published: "2026-11-19",
        summary:
          "PromptPrinter on your own computer with a free model through Ollama: what you need, the steps in brief and what is different then.",
        updated: "2026-12-20",
      },
    ],
  },
];

/** Flat reading order across all groups, drives step numbers and prev/next. */
export const DOCS_ORDER: DocArticle[] = DOCS_GROUPS.flatMap((g) => g.articles);

export function docHref(slug: string): string {
  return `/docs/${slug}`;
}

export function docBySlug(slug: string): DocArticle | undefined {
  return DOCS_ORDER.find((a) => a.slug === slug);
}

/** 1-based position in the reading path, for the "Step n of m" label. */
export function docStep(slug: string): number {
  return DOCS_ORDER.findIndex((a) => a.slug === slug) + 1;
}

/**
 * The articles before and after `slug` in the reading order; either side is
 * null at the ends, so the footer renders one link instead of two.
 */
export function docNeighbours(slug: string): {
  prev: DocArticle | null;
  next: DocArticle | null;
} {
  const i = DOCS_ORDER.findIndex((a) => a.slug === slug);
  if (i === -1) return { prev: null, next: null };
  return {
    prev: i > 0 ? DOCS_ORDER[i - 1] : null,
    next: i < DOCS_ORDER.length - 1 ? DOCS_ORDER[i + 1] : null,
  };
}
