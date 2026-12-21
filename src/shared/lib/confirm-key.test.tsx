import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { isComposing, isConfirmKey } from "@/shared/lib/confirm-key";

// Real React keyboard events, so the test reads `nativeEvent` the way the components do.
function field() {
  const seen = vi.fn<(result: { confirm: boolean; composing: boolean }) => void>();
  render(<input aria-label="Name" onKeyDown={(e) => seen({ confirm: isConfirmKey(e), composing: isComposing(e) })} />);
  const press = (init: Parameters<typeof fireEvent.keyDown>[1]) => {
    fireEvent.keyDown(screen.getByLabelText("Name"), init);
    return seen.mock.lastCall?.[0];
  };
  return press;
}

describe("isConfirmKey", () => {
  it("confirms on Enter outside a composition", () => {
    expect(field()({ key: "Enter" })).toEqual({ confirm: true, composing: false });
  });

  it("leaves Shift to the field: Shift+Enter is still Enter here", () => {
    expect(field()({ key: "Enter", shiftKey: true })?.confirm).toBe(true);
  });

  it("does not confirm while an input method is composing", () => {
    expect(field()({ key: "Enter", isComposing: true })).toEqual({ confirm: false, composing: true });
  });

  it("does not confirm on Safari's Enter that ends a composition (key code 229)", () => {
    expect(field()({ key: "Enter", keyCode: 229 })).toEqual({ confirm: false, composing: true });
  });

  it("does not confirm on other keys", () => {
    const press = field();
    expect(press({ key: "Escape" })?.confirm).toBe(false);
    expect(press({ key: "a" })?.confirm).toBe(false);
  });
});
