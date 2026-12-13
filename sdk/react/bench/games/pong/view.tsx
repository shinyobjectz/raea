// Pong's court drawn over one game state, shared by pong's view-alone bench (edit.view.tsx) and seedling's pong
// (seedling/edit.tsx); each brings its own state, events and sounds. edit.tsx keeps its own copy (game.ts says why).
// The game is a pure fold: live arrow keys when someone plays, the scripted attract match (input.ts) when nobody
// does. The court is drawn in its own units and scaled to fill whatever stage it is given.
import { AbsoluteFill, Easing, Mix, interpolate, type FrameInput, type VideoConfig } from "raea";
import { INPUT } from "./input";
import { CW, CH, PXX, CXX, BR, TARGET, EMPTY, type Game, type Mark } from "./game";
import { Score, Paddle } from "./parts";

export function PongView({
  g, frame, stage, inp, css, children,
}: {
  g: Game; frame: number; stage: VideoConfig; inp: FrameInput; css: string; children: React.ReactNode;
}) {
  const scale = Math.min(stage.width / CW, stage.height / CH);
  const ox = (stage.width - CW * scale) / 2;
  const oy = (stage.height - CH * scale) / 2;

  const flashOf = (kind: Mark["kind"]) => {
    let best = 0;
    for (const m of g.marks) {
      const age = frame - m.at;
      if (m.kind === kind && age >= 0 && age < 6) best = Math.max(best, 1 - age / 6);
    }
    return best;
  };
  const steerLean = (g.bx > 0 && (INPUT[frame] || EMPTY)[0] === "ArrowDown") || (inp && inp.keys && inp.keys.indexOf("ArrowDown") >= 0) ? 1.6 : 0;

  // the outcome, and when it landed
  const won = g.sP >= TARGET || g.sC >= TARGET;
  const endAt = g.ended !== null && g.ended <= frame ? g.ended : frame - 6;
  const cardLocal = won ? Math.max(0, frame - endAt) : 0;
  const cardO = won ? Math.min(1, cardLocal / 6) : 0;
  const cardRise = won ? (1 - Math.min(1, cardLocal / 8)) * 46 : 0;

  const hintShow = frame < 78 || (g.human && g.humanAt !== null && frame - g.humanAt < 90);
  const hintO = hintShow ? (frame < 60 ? 1 : Math.max(0, 1 - (frame - 60) / 18)) : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: "var(--brand-background)" }}>
      <style>{css}</style>

      {/* the court, scaled to fill the stage */}
      <div
        style={{
          position: "absolute", left: ox, top: oy, width: CW, height: CH,
          transform: `scale(${scale})`, transformOrigin: "top left",
        }}
      >
        {/* the hall's light: a pool on the table, the corners falling away */}
        <div
          style={{
            position: "absolute", left: 0, top: 0, width: CW, height: CH,
            background:
              "radial-gradient(118% 60% at 50% 46%, rgba(244,234,214,0.13), rgba(244,234,214,0.02) 58%, rgba(3,20,15,0.24) 100%)",
          }}
        />

        {/* the table's paint */}
        <div
          style={{
            position: "absolute", left: 40, top: 28, width: CW - 80, height: CH - 56,
            border: "10px solid rgba(244,234,214,0.6)", borderRadius: 10,
          }}
        />
        <div
          style={{
            position: "absolute", left: 50, top: CH / 2 - 4, width: CW - 100, height: 8,
            background: "repeating-linear-gradient(90deg, rgba(244,234,214,0.34) 0 38px, rgba(244,234,214,0) 38px 68px)",
          }}
        />
        {/* the net */}
        <div style={{ position: "absolute", left: CW / 2 - 16, top: 28, width: 32, height: CH - 56, background: "rgba(244,234,214,0.18)" }} />
        <div style={{ position: "absolute", left: CW / 2 - 5, top: 28, width: 10, height: CH - 56, background: "rgba(244,234,214,0.75)" }} />
        <div style={{ position: "absolute", left: CW / 2 - 24, top: 14, width: 48, height: 26, background: "var(--brand-ink)", borderRadius: 5 }} />
        <div style={{ position: "absolute", left: CW / 2 - 24, top: CH - 40, width: 48, height: 26, background: "var(--brand-ink)", borderRadius: 5 }} />

        {/* the hint */}
        <div
          style={{
            position: "absolute", left: 0, top: 150, width: CW, textAlign: "center",
            fontFamily: "var(--brand-font-heading)", fontWeight: 700, fontSize: "var(--brand-h3-size)",
            letterSpacing: "0.16em", color: "var(--brand-text)", opacity: hintO,
          }}
        >
          {g.human ? "YOUR MATCH — ARROW KEYS TO MOVE" : "FIRST TO 3"}
        </div>

        {/* the score, painted on the table */}
        <Score n={g.sP} x={170} y={260} live={g.point === "P"} align="left" />
        <Score n={g.sC} x={CW - 490} y={260} live={g.point === "C"} align="right" />

        {/* contact rings */}
        {g.marks.map((m, i) => {
          const age = frame - m.at;
          const isPoint = m.kind === "pointP" || m.kind === "pointC";
          const isTap = m.kind === "table";
          const life = isPoint ? 32 : isTap ? 18 : 22;
          const r = interpolate(age, [0, life], [BR, isPoint ? 210 : isTap ? 84 : 104], {
            extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic),
          });
          const o = interpolate(age, [0, life], [isPoint ? 0.7 : 0.85, 0], {
            extrapolateLeft: "clamp", extrapolateRight: "clamp",
          });
          return (
            <div
              key={i}
              style={{
                position: "absolute", left: m.x - r, top: m.y - r, width: r * 2, height: r * 2,
                borderRadius: "50%", opacity: o,
                border: `7px solid ${isPoint ? "var(--brand-accent)" : "var(--brand-text)"}`,
              }}
            />
          );
        })}

        {/* the ball: ghosts, shadow, then the ball itself */}
        {g.phase === "play" ? (
          <>
            <div
              style={{
                position: "absolute", left: g.bx - g.vx * 1.15 * 3 - BR, top: g.by - g.vy * 1.15 * 3 - BR,
                width: BR * 2, height: BR * 2, borderRadius: "50%", background: "var(--brand-text)", opacity: 0.06,
              }}
            />
            <div
              style={{
                position: "absolute", left: g.bx - g.vx * 1.15 * 2 - BR, top: g.by - g.vy * 1.15 * 2 - BR,
                width: BR * 2, height: BR * 2, borderRadius: "50%", background: "var(--brand-text)", opacity: 0.1,
              }}
            />
            <div
              style={{
                position: "absolute", left: g.bx - g.vx * 1.15 - BR, top: g.by - g.vy * 1.15 - BR,
                width: BR * 2, height: BR * 2, borderRadius: "50%", background: "var(--brand-text)", opacity: 0.16,
              }}
            />
          </>
        ) : null}
        <div
          style={{
            position: "absolute", left: g.bx + 13 - BR, top: g.by + 18 - BR, width: BR * 2, height: BR * 2,
            borderRadius: "50%", background: "rgba(3,20,15,0.3)",
          }}
        />
        <div
          style={{
            position: "absolute", left: g.bx - BR, top: g.by - BR, width: BR * 2, height: BR * 2,
            borderRadius: "50%", background: "var(--brand-text)",
          }}
        />

        {/* the opponent's paddle, then the player's */}
        <Paddle x={CXX} y={g.cy} face="var(--brand-ink)" edge="var(--brand-color-3)" flash={flashOf("paddleC")} lean={0} edgeLeft={false} />
        <Paddle x={PXX} y={g.py} face="var(--brand-accent)" edge="var(--brand-text)" flash={flashOf("paddleP")} lean={steerLean} edgeLeft />

        {/* the outcome */}
        {won ? (
          <div style={{ position: "absolute", left: 0, top: 0, width: CW, height: CH, background: "rgba(3,20,15,0.42)", opacity: cardO }}>
            <div
              style={{
                position: "absolute", left: CW / 2 - 430, top: CH / 2 - 260 + cardRise, width: 860, height: 520,
                background: "var(--brand-accent)", borderRadius: "var(--brand-radius)",
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                boxShadow: "0 30px 70px rgba(3,20,15,0.5)",
              }}
            >
              <div
                style={{
                  fontFamily: "var(--brand-font-heading)", fontWeight: 700, lineHeight: 1,
                  fontSize: "var(--brand-h3-size)", letterSpacing: "0.16em", color: "var(--brand-on-accent)",
                }}
              >
                {g.sP > g.sC ? "YOU WIN" : "YOU LOSE"}
              </div>
              <div
                style={{
                  marginTop: 34, fontFamily: "var(--brand-font-heading)", fontWeight: 700, lineHeight: 1,
                  fontSize: "var(--brand-h1-size)", letterSpacing: "0.01em", color: "var(--brand-on-accent)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {g.sP} — {g.sC}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {children}
      <Mix lufs={-14} ceiling={-1.5} />
    </AbsoluteFill>
  );
}
