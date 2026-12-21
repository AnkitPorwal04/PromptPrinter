import type { ComponentProps } from "react";
import { cn } from "@/shared/lib/utils";

/**
 * Entry for content that must already be readable in the first frame.
 *
 * The counterpart to `FadeIn`, with a difference that matters: `FadeIn` is a client component and delivers `opacity: 0` in the
 * HTML, the content appears only after hydration. For everything below the first frame that is right (it fades in on scroll). For
 * the heading and the first paragraph of a page it holds back exactly the text the visitor waits for and that Lighthouse measures
 * as the largest element.
 *
 * `Rise` is pure CSS (`.enter-rise` in globals.css): visible from the first frame, also without JavaScript, and a server component.
 */
export function Rise({
  delay = 0,
  className,
  style,
  ...props
}: ComponentProps<"div"> & { delay?: number }) {
  return (
    <div
      className={cn("enter-rise", className)}
      style={delay ? { animationDelay: `${delay}s`, ...style } : style}
      {...props}
    />
  );
}
