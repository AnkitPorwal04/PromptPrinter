// What was in a field before hydration belongs in the form's state afterwards.
//
// The sign-in pages and the two password-reset pages arrive with the form ready from the server, React hydrates only afterwards, on
// a slow network seconds later. What was typed or filled in by the browser or password manager in between is only in the field:
// React leaves the value alone when hydrating but triggers no onChange for it (only react-dom-experimental does), so the state stays
// empty. Without this step the form says "Please enter a valid email" next to a visibly entered address, and on the next render React
// resets the field to the empty state. The forms therefore call these functions once after mounting; afterwards onChange reports
// every change itself.

/** Passes a non-empty value of the field on to `adopt`. */
export function adoptPrefilledValue(input: HTMLInputElement | null, adopt: (value: string) => void): void {
  if (input && input.value !== "") adopt(input.value);
}

/** Passes a set checkmark on to `adopt`. */
export function adoptPrefilledCheck(input: HTMLInputElement | null, adopt: (checked: true) => void): void {
  if (input?.checked) adopt(true);
}
