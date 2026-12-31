/** Classes in one, without those that aren't there. */
export const cx = (...all: (string | undefined)[]) => all.filter(Boolean).join(" ");
