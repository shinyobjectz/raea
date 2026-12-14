// A Bevy-named entry point re-exporting the files named; the old subpaths and this one export the same values.
// raea/time (bevy_time): the frame and the composition's time. useCurrentFrame is Time<Virtual> at the composition's fps.
export { Clock, useCurrentFrame, useVideoConfig, useLocalTime, type ClockProps, type TimelineWord, type VideoConfig, type FrameInput, type InputTimeline, type Perception, type LocalTime } from "@raea/app/clock";
