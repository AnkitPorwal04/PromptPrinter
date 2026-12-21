// How much of a project's files and repository goes to the model. One place for the code that enforces the limits
// (project-context.ts, brain-sources.ts) and for the help (/docs/files) that names them. Without dependencies, so the page reads
// the numbers without pulling in the server code.

// The files share a budget in the context of every chat turn (REDESIGN.md §7): .md first, then in upload order. Each file has a
// limit of its own so one large file doesn't crowd out the rest; what no longer fits is still named. Every character here costs on
// EVERY turn of a project chat.
export const FILES_TOTAL_BUDGET = 12000;
export const FILES_PER_FILE_CAP = 3000;

/** A file name stands at most this long in the context and the analysis; the database accepts as much too. */
export const FILE_NAME_CAP = 255;

// With project memory both shrink, that is the feature's cost gain: which stack runs here is derived once and stands ready as a
// block of at most BRAIN_PROMPT_BUDGET characters (shared/lib/project-brain.ts). The files stay in anyway, they carry more than
// stack facts, such as an API doc or a requirements list the memory shouldn't have to remember.
export const FILES_TOTAL_BUDGET_WITH_BRAIN = 6000;
export const FILES_PER_FILE_CAP_WITH_BRAIN = 2000;

// The analysis for the memory reads many times more: it runs ONCE, and afterwards only its result travels with every turn, not the
// raw files.
export const ANALYSIS_TEXT_TOTAL_BUDGET = 60000;
export const ANALYSIS_TEXT_PER_FILE_BUDGET = 12000;

/**
 * How many screenshots go into an analysis.
 *
 * Images are the most expensive part of an analysis (they travel as Base64 in the request and the provider bills them by pixel
 * area), and the marginal benefit falls quickly: the third screenshot of the same app shows the same design language as the first.
 * Three is the number at which overview, detail page and form still fit.
 */
export const MAX_ANALYSIS_IMAGES = 3;
