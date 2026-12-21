// The addresses and texts of the /skill page, in one place and read against the skill in skill/ (README, skill 0.4.1 in the
// download). The skill's measurement is in skill/README.md, not on the page: it leads directly to the download.

/** The skill's source in this repo, for the "on GitHub" link. */
export const SKILL_SOURCE_URL = "https://github.com/BajKasum/PromptPrinter/tree/main/skill";

/** The skill in the version the ZIP carries (file SKILL.md, field version). */
export const SKILL_VERSION = "0.4.1";

/** The file's name, also in the commands for comparing the checksum. */
export const SKILL_ZIP_FILENAME = `promptprinter-pp-${SKILL_VERSION}.zip`;

/**
 * The ZIP lives in public/skill/ and comes from this page itself: a fixed file whose bytes never change, unlike an archive GitHub
 * packs anew on every request. Under /skill because the path is already public (PUBLIC_PREFIXES in shared/lib/app-routes.ts); an
 * own folder like /downloads would send visitors without an account to sign-in.
 */
export const SKILL_ZIP_URL = `/skill/${SKILL_ZIP_FILENAME}`;

/**
 * SHA-256 of the file at SKILL_ZIP_URL. Version, file and checksum change only together; skill-data.test.ts recomputes the checksum
 * of the file in public/ on every test run. The ZIP is the skill/ folder as it stands in the repo, packed with (without
 * core.autocrlf=false on Windows every text file would get CRLF):
 *   git -c core.autocrlf=false archive --format=zip --prefix=promptprinter-pp-<version>/ -o <file> HEAD:skill
 */
export const SKILL_ZIP_SHA256 = "25ee9101377a220e4548ae7ef97cf5cd8ad8280ba7c65608e66d92b4dbc01b52";

export const SKILL_CARDS = [
  {
    mascot: "researching",
    title: "It reads what's there",
    body: "The conversation, the Git state, your project's rule files and the files that matter for your task. It doesn't read files with secrets such as .env.",
  },
  {
    mascot: "delivering",
    title: "It writes a work order",
    body: "A finished work order for your agent, with the places that matter and the tests that go with it. If something is really unclear, it asks one question at most instead of guessing.",
  },
  {
    mascot: "waiting",
    title: "It waits for your yes",
    body: "It changes no file and runs nothing. You read the work order, and only after your yes does your agent get going.",
  },
] as const;

export const SKILL_INSTALL_STEPS = [
  {
    title: "Download",
    body: "Download the ZIP, compare it with the checksum above and unpack it. It is a fixed version: a cloned repository would have the current state, which the checksum doesn't cover.",
  },
  {
    title: "Install",
    body: "Start the installer in the unpacked folder (Node 22 or newer). It puts the skill into ~/.claude/skills/pp. You can also do it by hand: copy the pp/ folder there.",
    code: "node install.mjs",
  },
  {
    title: "Use it",
    body: "In Claude Code, type /pp and what should happen next.",
    code: "/pp Lock sign-in after five failed attempts",
  },
] as const;
