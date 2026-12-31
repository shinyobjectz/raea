// The chart in the README: raea render speed.tsx speed.png --at 0:00
import { film } from "raea";
import geist from "../../ui/geist.woff2";
import serif from "./instrument-serif.ttf";
import pip from "./pip.svg";

/** The middle of each tool's runs, in seconds: all twelve ads, then all twelve again with a new price. */
const TIMES: [name: string, all: number, price: number][] = [
  ["Render Anything", 36.5, 7.9],
  ["Remotion", 728.2, 729.2],
  ["HyperFrames", 861.6, 813],
];
const INK = "#121213",
  GREY = "#5d5e63",
  MOST = Math.max(...TIMES.flatMap(([, all, price]) => [all, price])),
  LONG = 760;
const said = (s: number) =>
  s < 60 ? `${s} s` : `${Math.floor(Math.round(s) / 60)} min ${Math.round(s) % 60} s`;
const text = { position: "absolute", whiteSpace: "nowrap", color: INK } as const;

function Bars(p: { top: number; title: string; times: number[] }) {
  return (
    <>
      <div style={{ ...text, left: 96, top: p.top, fontSize: 30, fontWeight: 600 }}>{p.title}</div>
      {p.times.map((s, i) => {
        const top = p.top + 62 + i * 54,
          ours = !i;
        return (
          <>
            {ours && (
              <img
                src={pip}
                style={{ position: "absolute", left: 92, top: top + 1, width: 34, height: 31 }}
              />
            )}
            <div
              style={{
                ...text,
                left: ours ? 138 : 96,
                top: top - 2,
                fontSize: 27,
                fontWeight: ours ? 600 : 400,
              }}
            >
              {TIMES[i][0]}
            </div>
            <div
              style={{
                position: "absolute",
                left: 400,
                top: top + 2,
                width: Math.max(8, (LONG * s) / MOST),
                height: 28,
                borderRadius: 7,
                background: ours ? "#ff5a1f" : "#dcd9cf",
              }}
            />
            <div
              style={{
                ...text,
                left: 400 + Math.max(8, (LONG * s) / MOST) + 18,
                top: top - 2,
                fontSize: 27,
                fontWeight: ours ? 600 : 400,
                color: ours ? "#c93a08" : GREY,
              }}
            >
              {said(s)}
            </div>
          </>
        );
      })}
    </>
  );
}

export default film({
  width: 1600,
  height: 800,
  fps: 30,
  frames: 1,
  fonts: [geist, serif],
  view: () => (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "#faf9f5",
        fontFamily: "Geist",
        letterSpacing: "-0.02em",
      }}
    >
      <div
        style={{
          ...text,
          left: 94,
          top: 70,
          fontSize: 74,
          fontWeight: 600,
          letterSpacing: "-0.05em",
        }}
      >
        Twelve 4K ads
      </div>
      <div
        style={{
          ...text,
          left: 572,
          top: 62,
          fontSize: 86,
          fontFamily: "Instrument Serif",
          fontStyle: "italic",
          letterSpacing: "-0.03em",
        }}
      >
        in one go.
      </div>
      <Bars top={218} title="Make all 12" times={TIMES.map((t) => t[1])} />
      <Bars top={490} title="Change the price in all 12" times={TIMES.map((t) => t[2])} />
    </div>
  ),
});
