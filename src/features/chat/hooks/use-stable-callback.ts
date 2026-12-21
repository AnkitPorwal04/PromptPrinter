"use client";

import "client-only";

import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A function with a stable identity that always runs the version of the latest render. For callbacks to `memo` components: a new
 * function per render would redraw them each time, one with fixed dependencies would see a stale state. Call only from events,
 * never while rendering.
 */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}
