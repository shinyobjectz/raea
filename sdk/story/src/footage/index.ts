// raea/story's footage: a story told in real clips as typed data, checked against the story, compiled to a shot list.
export * from "./model.ts";
export { checkFootage } from "./checks.ts";
export { footageCut, footageFrames, credits, type FootageCut } from "./compile.ts";
