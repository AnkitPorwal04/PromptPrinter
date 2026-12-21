// Keyboard shortcuts for the account menu destinations. One place defines them, three read them: the global listener
// (use-nav-shortcuts.ts), the hints in the account menu and the command palette. So a hint can never promise a shortcut that
// nobody intercepts, and vice versa.
// The choice of keys:
// - Settings on Ctrl/⌘ + comma, the common convention (Claude, VS Code, Slack, macOS apps). In the browser it is free, Chrome gives the page precedence.
// - The other two on Ctrl/⌘ + Shift + letter. Only with Shift, because Ctrl + letter is almost entirely taken by the browser and
//   some of them (Ctrl+N, Ctrl+T, Ctrl+W) a page may not intercept at all. U = Usage, S = Saved.
// - Alt is excluded: Ctrl+Alt is AltGr on Windows, so on a Swiss or German keyboard "@", "€" or "#". A shortcut on it would prevent typing.

export type Shortcut = {
  /** `KeyboardEvent.key` in Kleinbuchstaben. */
  key: string;
  shift: boolean;
};

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** Does the event hit exactly this shortcut? Shift must match exactly, otherwise Ctrl+Shift+B also triggers the sidebar's Ctrl+B (and vice versa). */
export function matchesShortcut(e: KeyLike, s: Shortcut): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  if (e.shiftKey !== s.shift) return false;
  return e.key.toLowerCase() === s.key;
}

/** macOS shows symbols (⇧⌘U), all others the spelled-out key. */
export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}

export function formatShortcut(s: Shortcut, mac: boolean, ctrlLabel = "Strg"): string {
  const key = s.key === "," ? "," : s.key.toUpperCase();
  if (mac) return `${s.shift ? "⇧" : ""}⌘${key}`;
  return [ctrlLabel, s.shift ? "Shift" : null, key].filter(Boolean).join("+");
}

/** For `aria-keyshortcuts`: both modifiers, because both work. */
export function ariaShortcut(s: Shortcut): string {
  const key = s.key === "," ? "," : s.key.toUpperCase();
  const shift = s.shift ? "Shift+" : "";
  return `Control+${shift}${key} Meta+${shift}${key}`;
}
