/** Tells whoever uses a part of an event the part hears too. Solid takes a function, or one with what to give it first. */
export const call = (theirs: unknown, e: Event) =>
  Array.isArray(theirs) ? theirs[0](theirs[1], e) : typeof theirs === "function" && theirs(e);
