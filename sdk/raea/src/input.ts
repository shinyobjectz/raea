// A Bevy-named entry point re-exporting the files named; the old subpaths and this one export the same values.
// raea/input (bevy_input, bevy_input_focus): the frame's input.
export { useInput, keyEdges, wireKeys } from "@raea/app/games";
export type { FrameInput, InputTimeline } from "@raea/app/clock";
// InputRegion (input-region.tsx) joins when it is committed
