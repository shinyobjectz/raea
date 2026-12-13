// raea cloud's dashboard in the dark: one copy, the dashboard's own (board-simple/dark.js, which raea cloud's web page
// uses too since 11-24), so the desktop's dark and the web's can't drift. What it does is said there.
// @ts-expect-error: plain JS beside the dashboard's other modules, untyped
export { darken, turnDeclaration } from "../../site/cloud/board-simple/dark.js"
