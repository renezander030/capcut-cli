import { renameSync } from "node:fs";
import { performance } from "node:perf_hooks";

// Windows runners can retain a handle after the last child exits. Retry only
// lock-related failures, with growing pauses and a 30-second monotonic budget.
export function renameWhenReleased(
  from,
  to,
  {
    platform = process.platform,
    rename = renameSync,
    now = () => performance.now(),
    wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  } = {},
) {
  const deadline = now() + 30_000;
  let pause = 100;
  for (;;) {
    try {
      return rename(from, to);
    } catch (error) {
      const remaining = deadline - now();
      if (platform !== "win32" || !["EPERM", "EBUSY", "EACCES"].includes(error.code) || remaining <= 0) throw error;
      wait(Math.min(pause, remaining));
      pause = Math.min(pause * 2, 1_000);
    }
  }
}
