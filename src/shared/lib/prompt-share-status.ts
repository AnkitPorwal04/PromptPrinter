import { checkPrompt, type PromptRisk, type PromptRiskKind } from "@/shared/lib/prompt-check";

/**
 * Whether a saved prompt is shared by link (/shared/<token>, migration 0057), as the browser learns it from
 * `GET /api/prompts/<id>/share`. A shared prompt stands in its current version at once under the link; whoever gives it a new text
 * (edit, restore an old version, save as a new version in the chat) checks for keys and personal details beforehand as before sharing.
 *
 * "loading" and "error" mean: unknown. Unknown counts as shared when writing, because a read error or a slow answer must not switch
 * off the confirmation. The sharing bar shows "error" as a state of its own with a reload button, never as private.
 */
export type ShareStatus =
  | { status: "loading" }
  | { status: "shared"; token: string }
  | { status: "private" }
  | { status: "error" };

/**
 * Reads the state. A prompt is private only if the answer says so expressly (`token: null`); every error (network, status,
 * unexpected answer) becomes "error".
 */
export async function fetchShareStatus(promptId: string): Promise<ShareStatus> {
  try {
    const res = await fetch(`/api/prompts/${promptId}/share`);
    if (!res.ok) return { status: "error" };
    const body = (await res.json()) as { token?: unknown } | null;
    if (body?.token === null) return { status: "private" };
    return typeof body?.token === "string" && body.token ? { status: "shared", token: body.token } : { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Only a surely private prompt gets a new text without a check. */
export function mayBePublic(share: ShareStatus): boolean {
  return share.status !== "private";
}

// What asks before publishing. The other finds of the prompt check (commands, files, slipped-in instructions, links) concern the
// AI that gets the prompt, not the readers of the link.
const PUBLIC_RISKS = new Set<PromptRiskKind>(["secret", "personal"]);

/** Keys and personal details in the text: sharing asks about them before the text becomes public. */
export function publicRisks(text: string): PromptRisk[] {
  return checkPrompt(text).filter((r) => PUBLIC_RISKS.has(r.kind));
}

/** What is asked before writing a new text: nothing for a surely private prompt. */
export function risksBeforeWriting(share: ShareStatus, text: string): PromptRisk[] {
  return mayBePublic(share) ? publicRisks(text) : [];
}

/** The finds in one line, per kind with the shortened locations ("Key (sk-a…89); …"). */
export function riskSummary(risks: PromptRisk[], labels: Record<PromptRiskKind, string>): string {
  return risks.map((r) => `${labels[r.kind]} (${r.samples.join(", ")})`).join("; ");
}
