// Where "Open in ChatGPT" and "Open in Claude" lead (prompt-actions.tsx).
//
// An address with prefilled text (chatgpt.com/?q=, claude.ai/new?q=) is officially documented by neither provider; on ChatGPT it
// reportedly sends the text immediately (reported by Tenable as a prompt-injection route), on Claude it is lost without sign-in on
// the detour through the login page. So the safe way applies to both: the prompt is on the clipboard, the page opens empty, the
// person pastes it and sends it themselves.

export type OpenTarget = "chatgpt" | "claude";

const TARGETS: Record<OpenTarget, string> = {
  chatgpt: "https://chatgpt.com/",
  claude: "https://claude.ai/new",
};

export function openTargetFor(target: OpenTarget): { url: string } {
  return { url: TARGETS[target] };
}
