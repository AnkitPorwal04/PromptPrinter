"use client";

import "client-only";

import { useEffect, useState } from "react";

/**
 * The id of the section whose heading last passed the reading mark (for the table of contents); `null` before the first heading. At
 * the end of the page the last section counts, even if it no longer reaches the mark.
 */
export function useActiveSection(ids: readonly string[], offset = 160): string | null {
  const [active, setActive] = useState<string | null>(null);
  // As a string: a newly built list with the same ids doesn't restart the effect.
  const key = ids.join(" ");

  useEffect(() => {
    const sections = key.split(" ").filter(Boolean);
    let frame = 0;

    const update = () => {
      frame = 0;
      const passed = sections.filter((id) => {
        const heading = document.getElementById(id);
        return heading !== null && heading.getBoundingClientRect().top <= offset;
      });
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      setActive((atEnd ? sections.at(-1) : passed.at(-1)) ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [key, offset]);

  return active;
}
