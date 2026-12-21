import * as z from "@/shared/lib/zod";

// The trial run (api/test-run): a finished prompt goes once to the person's model, without Finn's system prompt.

/** This long a prompt for a trial run may be, in characters. Longer is no prompt any more but a document. */
export const TEST_RUN_MAX_PROMPT_CHARS = 20_000;

/** The request's body: the prompt as UTF-8, with room for JSON. */
export const TEST_RUN_MAX_BODY_BYTES = TEST_RUN_MAX_PROMPT_CHARS * 4 + 1024;

/** Upper limit of the answer: enough to see where the prompt leads, not enough for a whole work at our cost. */
export const TEST_RUN_MAX_OUTPUT_TOKENS = 1500;

/**
 * With an own key: thinking models (Gemini, OpenAI) count thinking as output, with 1500 often no visible text would remain. The
 * own key bears the cost, the limit only keeps a whole work away.
 */
export const TEST_RUN_MAX_OUTPUT_TOKENS_BYOK = 6000;

/**
 * The system text of a trial run. No Finn, no rules: as close as possible to "pasting into an empty chat window". Empty doesn't
 * work, Anthropic rejects an empty system text.
 */
export const TEST_RUN_SYSTEM = "You are a helpful assistant.";

/**
 * `prompt` is the text that runs (with filled-in placeholders), `original` the prompt as Finn delivered it. In the free allowance
 * `original` is required: the server lets only delivered prompts run there.
 */
export const testRunRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(TEST_RUN_MAX_PROMPT_CHARS),
  original: z.string().trim().min(1).max(TEST_RUN_MAX_PROMPT_CHARS).optional(),
});
