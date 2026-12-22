import { mock } from "node:test";

// src/context.mjs stops collecting after 2.5 seconds and gives a search 1.5, measured with Date.now(). On a busy computer a test
// would then see an incomplete pack. These clocks take the machine's speed out of the tests; the program keeps its limits.

const STEP_MS = 1000;

/** A clock on which time never runs out: every look at it is a second earlier than the one before. Returns the way back. */
export function clockWithTimeToSpare() {
  let now = Date.now();
  const { mock: clock } = mock.method(Date, "now", () => (now -= STEP_MS));
  return () => clock.restore();
}

/** A clock on which `ms` pass between the first look and every later one. */
export function clockAfter(ms) {
  const start = Date.now();
  let looks = 0;
  const { mock: clock } = mock.method(Date, "now", () => (looks++ === 0 ? start : start + ms));
  return () => clock.restore();
}
