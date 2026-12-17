// A project's status, in the one word every screen uses for it (11-28, the oux audit: nine pages each had their own
// map, so a failed project read "It failed", "Stopped" and "Needs you"). Nothing of the page is in this file, so the
// API's tests read it as the dashboard does (test/dashboard.test.ts, apps/dashboard/docs/dashboard.feature).
export const STATUS = { draft: "Draft", queued: "To do", working: "Working", needs_you: "Waiting", needs_info: "Needs a brief", failed: "Failed", stopped: "Stopped", done: "Delivered", delivered: "Delivered" }
/** the board's columns are groups, not statuses: which one a status falls in. "stopped" is the folded group at the
 *  foot of To do */
export const STATUS_GROUP = { draft: "todo", queued: "todo", needs_info: "you", working: "working", needs_you: "you", failed: "you", stopped: "stopped", done: "done", delivered: "done" }
export const statusWord = (s) => STATUS[s] ?? ""
/** where the board draws a project. One a person stopped waits, folded, under To do; one that stopped by itself (a
 *  limit, a lost run) waits, as the Inbox says of it (harness/inbox.ts), so the Waiting column holds every project
 *  waiting on anyone (apps/dashboard/docs/home.feature HM4d). Every status has a place: a project is never off the board */
export const boardGroup = (p) => (p.status === "stopped" && !/^Stopped by your team/.test(p.error ?? "") ? "you" : STATUS_GROUP[p.status] ?? "todo")
