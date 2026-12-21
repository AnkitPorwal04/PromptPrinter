"use client";

import { LazyMotion, MotionConfig, domAnimation } from "framer-motion";

// `LazyMotion` with `domAnimation` instead of the full engine: animations, variants, hover/tap/focus, `whileInView` and
// `AnimatePresence` exit stay, layout animations (`layout`) and dragging (`drag`) drop out, which the app doesn't use. In return
// `m.*` applies everywhere instead of `motion.*` (`tests/guards/lazy-motion.test.ts`), otherwise the full engine would lie in the
// first chunk again (#135).
//
// Deliberately synchronous (`features={domAnimation}`) and not as a lazily loaded chunk: measured (Lighthouse mobile, five runs in
// alternation), lazy loading brought no shorter main thread but a later largest contentful paint, because every
// `initial={{ opacity: 0 }}` stayed invisible until the functions arrived.

/**
 * `prefers-reduced-motion` for the whole tree, public and signed-in.
 *
 * framer-motion does **not** respect the system setting by itself: without this `reducedMotion="user"` every `m.*` component
 * animates even if the user has turned motion off in the operating system.
 *
 * It lives here rather than in the ThemeProvider: the theme is a preference, this is an accessibility setting. It must not depend
 * on which part of the app one is in: the landing page is by far the most animated surface of the product.
 *
 * A client component in the root layout does **not** make the page dynamic; only a `headers()`/`cookies()` call would. The public
 * pages thus stay statically deliverable.
 */
export function MotionShell({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
