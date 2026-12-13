// A video made from code. Every frame of this title card is drawn by the function below, from the frame number: change
// a word, a colour or a timing here, render it again, and the video follows. Or leave a note on the video in the feed
// ("make the title bigger", "slower at the start") and Send it: your AI edits this file for you.
import { AbsoluteFill, Composition, Easing, interpolate, registerRoot, useCurrentFrame } from "raea";

// try changing these
const TITLE = "Hello from raea";
const LINE = "Made from code, on your Mac";
const BACKGROUND = "#101218";
const ACCENT = "#7c8cff";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

function Hello() {
  const f = useCurrentFrame();
  // the title rises in over the first second (30 frames), the line follows half a second later
  const rise = interpolate(f, [0, 30], [40, 0], { ...clamp, easing: Easing.out(Easing.cubic) });
  const title = interpolate(f, [0, 24], [0, 1], clamp);
  const line = interpolate(f, [15, 40], [0, 1], clamp);
  // the bar under the title grows from the middle
  const bar = interpolate(f, [20, 50], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  // and everything fades out over the last half second
  const out = interpolate(f, [135, 150], [1, 0], clamp);
  return (
    <AbsoluteFill style={{ background: BACKGROUND, justifyContent: "center", alignItems: "center", opacity: out }}>
      <div style={{ transform: `translateY(${rise}px)`, textAlign: "center" }}>
        <div style={{ fontFamily: "Inter", fontWeight: 800, fontSize: 120, letterSpacing: -3, color: "#ffffff", opacity: title }}>{TITLE}</div>
        <div style={{ margin: "28px auto", width: 520 * bar, height: 8, borderRadius: 4, background: ACCENT }} />
        <div style={{ fontFamily: "Inter", fontWeight: 500, fontSize: 48, color: "#b8bdd0", opacity: line }}>{LINE}</div>
      </div>
    </AbsoluteFill>
  );
}

// 1920 by 1080 at 30 frames a second, 150 frames: five seconds
registerRoot(() => <Composition id="hello" component={Hello} width={1920} height={1080} fps={30} durationInFrames={150} />);
