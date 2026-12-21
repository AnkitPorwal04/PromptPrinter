import "server-only";

// The sentences (`detail`) of the api/cli/* responses a terminal gets. Machine-oriented and English, since no page shows
// them: the terminal reads `kind` and writes its own texts. The responses to the browser (approval, api/cli/approve), by
// contrast, are in the dictionary, in the user's language.
export const CLI_PROBLEMS = {
  invalidCode: "The device code is unknown or was already used.",
  expired: "The device code expired. Start the login again.",
  denied: "The login was denied in the browser.",
  slowDown: "Polling too fast. Wait for the given interval.",
  sessionFailed: "The session could not be issued. Start the login again.",
  invalidToken: "The refresh token is not valid any more. Log in again.",
  unauthorized: "The access token is missing or not valid.",
  unavailable: "The service is not available right now. Try again later.",
  invalidQuery: "The search is longer than 200 characters or the limit is not a number.",
  invalidPromptId: "The prompt id is not valid.",
  promptNotFound: "There is no saved prompt with this id.",
} as const;
