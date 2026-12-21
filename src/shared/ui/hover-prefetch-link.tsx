"use client";

import { useState, type ComponentProps } from "react";
import Link from "next/link";

/**
 * A link that prefetches only when someone approaches it (mouse, keyboard, finger).
 *
 * Next prefetches every `<Link>` in the viewport. For a list with a hundred chats that is a hundred requests to dynamic routes,
 * each through the proxy and an auth query at Supabase, for chats that are almost never opened (#157). `prefetch={false}` alone
 * also keeps prefetching off on hover. So this wrapper switches to the default on hover, focus or touch: the click stays fast, the
 * rest of the list costs nothing. The pattern stands like this in the Next docs.
 *
 * For long lists (chats, projects). A single link that almost everyone clicks stays a `<Link>`.
 */
export function HoverPrefetchLink({
  onMouseEnter,
  onFocus,
  onTouchStart,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [armed, setArmed] = useState(false);
  return (
    <Link
      {...props}
      prefetch={armed ? null : false}
      onMouseEnter={(e) => {
        setArmed(true);
        onMouseEnter?.(e);
      }}
      onFocus={(e) => {
        setArmed(true);
        onFocus?.(e);
      }}
      onTouchStart={(e) => {
        setArmed(true);
        onTouchStart?.(e);
      }}
    />
  );
}
