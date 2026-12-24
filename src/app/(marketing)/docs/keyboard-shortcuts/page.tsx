import type { Metadata } from "next";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import { docMetadata } from "@/features/marketing/lib/article-metadata";

const doc = docBySlug("keyboard-shortcuts")!;

export const metadata: Metadata = docMetadata(doc);

const SHORTCUTS = [
  {
    keys: "⌘ K / Ctrl + K",
    what: "Open the command palette",
    detail: "Searches your chats, projects and pages and jumps straight there.",
  },
  {
    keys: "⌘ B / Ctrl + B",
    what: "Collapse and expand the sidebar",
    detail: "It stays that way, even on your next visit.",
  },
  {
    keys: "Enter",
    what: "Send message",
    detail: "In the chat's input field.",
  },
  {
    keys: "Shift + Enter",
    what: "Line break",
    detail: "For longer descriptions, without sending the message.",
  },
  {
    keys: "Esc",
    what: "Close",
    detail: "Closes the command palette, menus and the mobile menu.",
  },
];

export default function Page() {
  return (
    <DocsShell
      slug={doc.slug}
      title="Keyboard shortcuts"
      intro="A short list, on purpose. Five shortcuts are enough to get around without a mouse."
    >
      <div className="overflow-hidden rounded-xl border border-border">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-border bg-surface">
              <th className="px-4 py-2.5 text-[12px] font-mono uppercase tracking-[0.08em] text-tertiary">
                Shortcut
              </th>
              <th className="px-4 py-2.5 text-[12px] font-mono uppercase tracking-[0.08em] text-tertiary">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {SHORTCUTS.map((s) => (
              <tr key={s.keys} className="border-b border-border last:border-0">
                <td className="whitespace-nowrap px-4 py-3.5 align-top">
                  <span className="rounded-md border border-border bg-surface px-2 py-1 text-[12.5px] font-mono text-foreground/80">
                    {s.keys}
                  </span>
                </td>
                <td className="px-4 py-3.5">
                  <span className="block text-[14px] font-medium text-foreground">
                    {s.what}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-[1.55] text-secondary">
                    {s.detail}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>What can the command palette do?</h2>
      <p>
        It&apos;s the one shortcut really worth remembering. There&apos;s
        deliberately no search box in the interface taking up space all the
        time; instead you bring up search with a single keystroke, type a few
        letters and you&apos;re where you wanted to go.
      </p>
      <p>
        It finds pages, chats, projects and saved prompts by their title. It
        can also do a few things straight away: start a new chat or project,
        switch between light and dark, change the language and open this help.
      </p>

      <h2>Are there keyboard shortcuts on a phone?</h2>
      <p>
        No, there are none on a phone. Navigation works through the menu icon
        at the top left, which opens the same chat and project list as the
        sidebar on a computer.
      </p>
    </DocsShell>
  );
}
