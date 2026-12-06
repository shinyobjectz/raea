// raea/story's staging: a story's shots and blocking as typed data, checked against the story, compiled to a shot
// list, a camera per frame and motion jobs.
export * from "./model.ts";
export { checkStaging } from "./checks.ts";
export { Timeline, shotTimes, lengthOf, forward, type ShotTime, type AgentState, type ThingState, type Performed } from "./timeline.ts";
export { shotList, motionJobs, type MotionJob, type PathKey } from "./compile.ts";
export { vfov, project, fills, sizeOf, BODY, type View } from "./space.ts";
