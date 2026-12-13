// The keywords a plan the app makes starts with (raea docs/plan.feature PL8d): what's open, then what closes it. Where
// a task stands while open (making, waiting on the person) is read from its item and the work on it (words.ts
// standing), not from a keyword an agent must remember to set. A plan's own keywords (raea cloud's TODO MAKING
// REVIEW | DONE DROPPED, a client's) are read as they are.
export const APP_KEYWORDS = "TODO | DONE DROPPED"
