// A Bevy-named entry point re-exporting the files named; the old subpaths and this one export the same values.
// raea/state (bevy_state): states and their transitions, stepped by frame.
export * from "@raea/app/machine";
export { useGameState, useGameEvents, stepAll, type Playtest } from "@raea/app/games";
