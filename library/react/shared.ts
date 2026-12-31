import { useSyncExternalStore } from "react";

/** One thing for the whole page: `set` it from anywhere, and what calls `use` shows it. */
export function shared<T>() {
  let now: T | undefined;
  const hears = new Set<() => void>(),
    on = (hear: () => void) => {
      hears.add(hear);
      return () => void hears.delete(hear);
    };
  return {
    get: () => now,
    set: (to?: T) => {
      now = to;
      for (const hear of hears) hear();
    },
    use: () =>
      useSyncExternalStore(
        on,
        () => now,
        () => undefined,
      ),
  };
}
