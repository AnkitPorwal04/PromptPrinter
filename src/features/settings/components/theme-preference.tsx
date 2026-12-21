"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTheme } from "next-themes";
import { Sun, Moon, Monitor } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/i18n/provider";

const OPTIONS = [
  { value: "light", labelKey: "themeLight", Icon: Sun },
  { value: "dark", labelKey: "themeDark", Icon: Moon },
  { value: "system", labelKey: "themeSystem", Icon: Monitor },
] as const;

/**
 * The theme switch lives here now, not as a header button (Theme-Entscheidung,
 * REDESIGN): the public site keeps one deliberate, always-light mood, and
 * inside the app the choice is a considered workspace preference instead of a
 * one-click header toy. next-themes still does the actual work, persists to
 * localStorage, resolves "system" via prefers-color-scheme, only the UI
 * surface moved from the topbar to here.
 */
export function ThemePreference() {
  const t = useT();
  const { theme, setTheme } = useTheme();
  // Gate the active-option highlight on mount so the server render and first
  // client render agree (the stored theme is only knowable client-side).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const activeIndex = mounted ? OPTIONS.findIndex((o) => o.value === theme) : -1;
  // Before hydration (or with an unknown theme value) EXACTLY one radio must still stand in the tab index, otherwise the group can't
  // be reached by keyboard at all.
  const focusableIndex = activeIndex === -1 ? 0 : activeIndex;

  function selectAndFocus(index: number) {
    buttonRefs.current[index]?.focus();
    setTheme(OPTIONS[index].value);
  }

  // `role="radiogroup"` + `role="radio"` promise the WAI-ARIA radio-group pattern (arrow keys switch the selection, only ONE radio in
  // the tab index): so each button must not be reachable by Tab individually, and a key must do something. A prop of the pattern,
  // not the pattern itself, would be a sham.
  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = (index + 1) % OPTIONS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = (index - 1 + OPTIONS.length) % OPTIONS.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = OPTIONS.length - 1;
    }
    if (next === null) return;
    event.preventDefault();
    selectAndFocus(next);
  }

  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t.settings.appearance}>
      {OPTIONS.map(({ value, labelKey, Icon }, index) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={index === focusableIndex ? 0 : -1}
            onClick={() => setTheme(value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              "flex flex-col items-center gap-2 rounded-xl border px-3 py-3.5 text-[13px] transition-colors",
              active
                ? "border-accent/50 bg-accent-subtle text-accent-text"
                : "border-border bg-surface text-foreground/70 hover:border-border-strong hover:bg-surface-hover hover:text-foreground"
            )}
          >
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
            {t.settings[labelKey]}
          </button>
        );
      })}
    </div>
  );
}
