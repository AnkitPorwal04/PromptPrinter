// The prompt check lives in shared/lib/prompt-check.ts because it also runs before sharing a saved prompt
// (features/prompts/components/share-prompt.tsx). The chat still imports it through this path.
export { checkPrompt, type PromptRisk, type PromptRiskKind } from "@/shared/lib/prompt-check";
