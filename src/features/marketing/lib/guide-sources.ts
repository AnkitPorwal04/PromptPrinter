// The providers' official prompting guides that the prompting guide rests on. Every factual statement in the guide points to one of
// them; a new source is added only here. Only pages of the providers themselves (guide-sources.test.ts checks the addresses).

export const GUIDE_SOURCES = {
  "anthropic-overview": {
    publisher: "Anthropic",
    title: "Prompt engineering overview",
    url: "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview",
  },
  "anthropic-best": {
    publisher: "Anthropic",
    title: "Prompting best practices",
    url: "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices",
  },
  "anthropic-success": {
    publisher: "Anthropic",
    title: "Define success criteria and build evaluations",
    url: "https://platform.claude.com/docs/en/test-and-evaluate/develop-tests",
  },
  "anthropic-hallucinations": {
    publisher: "Anthropic",
    title: "Reduce hallucinations",
    url: "https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations",
  },
  "openai-guide": {
    publisher: "OpenAI",
    title: "Prompt engineering",
    url: "https://developers.openai.com/api/docs/guides/prompt-engineering",
  },
  "openai-reasoning": {
    publisher: "OpenAI",
    title: "Reasoning best practices",
    url: "https://developers.openai.com/api/docs/guides/reasoning-best-practices",
  },
  "openai-gpt5": {
    publisher: "OpenAI",
    title: "GPT-5 prompting guide (archived)",
    url: "https://developers.openai.com/cookbook/examples/gpt-5/gpt-5_prompting_guide",
  },
  "openai-optimizer": {
    publisher: "OpenAI",
    title: "GPT-5 prompt migration and improvement with the prompt optimizer",
    url: "https://developers.openai.com/cookbook/examples/gpt-5/prompt-optimization-cookbook",
  },
  "google-strategies": {
    publisher: "Google",
    title: "Prompt design strategies",
    url: "https://aistudio.google.com/docs/prompting-strategies",
  },
} as const;

export type GuideSourceId = keyof typeof GUIDE_SOURCES;
