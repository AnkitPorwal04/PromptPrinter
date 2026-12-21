import type { KeyboardEvent } from "react";

// People who type Japanese, Chinese or Korean press Enter to pick a candidate from the input method (IME). That same
// keypress must not also send, save or run a command: while the IME is composing, the key belongs to it.

/**
 * The key code browsers report for a key the IME handles. Safari sends the Enter that ends a composition after
 * `compositionend`, so `isComposing` is already false there, but the key code is still 229.
 */
const IME_KEY_CODE = 229;

/** Whether an input method is composing text as the key goes down. */
export function isComposing(e: KeyboardEvent): boolean {
  return e.nativeEvent.isComposing || e.nativeEvent.keyCode === IME_KEY_CODE;
}

/**
 * Enter that confirms, saves or sends: Enter outside a composition. Whether Shift+Enter adds a line stays with the
 * field, as before: the chat boxes check `!e.shiftKey` themselves.
 */
export function isConfirmKey(e: KeyboardEvent): boolean {
  return e.key === "Enter" && !isComposing(e);
}
