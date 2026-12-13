// Ids for what people write on an item: a note (n-new-…) and a review comment (cm-…).

/** A new note's or comment's id: the time and a random tail, as a message's (feed/messages.ts messageId). A count from
 *  page load started again at cm-1 on every reload, so a kept item's comments came to share ids, and comment_task and
 *  `raea show --working` marked the wrong one (0.1.4 review). */
export const noteId = (prefix: "cm" | "n-new", now = Date.now()) => `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
