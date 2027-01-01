// raea help sound > sound.tsx
// raea render sound.tsx study.mp4       (try --in floor=smooth or --in edit=bold)
// raea play sound.tsx --in play=paper   (hold the pointer or space to tear)
// Keep the source mounted. Each scene shares its movement with the mixer.
import {
  createSignal,
  film,
  foley,
  For,
  game,
  onFrame,
  onKey,
  Part,
  ramp,
  useFactors,
  useFrame,
  useKey,
  usePointer,
} from "raea";

const fps = 30,
  ink = "#102443",
  milk = "#fff4d8",
  red = "#ff5036",
  yellow = "#ffcc4d";
const time = () => {
  const f = useFrame();
  return () => f() / fps;
};
const steps = (n: number) => Array.from({ length: n }, (_, i) => i);
const smooth = (x: number) => x * x * (3 - 2 * x);
const canvas = { position: "absolute", inset: 0 } as const;

function Label(p: { number: string; title: string; note: string; color?: string }) {
  return (
    <div style={{ position: "absolute", left: 54, top: 40, color: p.color ?? ink }}>
      <div style={{ "font-size": 19, "font-weight": 700, "letter-spacing": 3 }}>
        SOUND STUDIES　 /　 {p.number}
      </div>
      <div style={{ "font-size": 69, "font-weight": 800, "letter-spacing": -3 }}>{p.title}</div>
      <div style={{ "font-size": 25 }}>{p.note}</div>
    </div>
  );
}

// The free end takes longer to respond than the end at the mast.
function Wind() {
  const t = time(),
    gust = (s: number) =>
      Math.sin(Math.PI * ramp(s, 0.15, 1.5)) ** 2 * 0.65 +
      Math.sin(Math.PI * ramp(s, 1.95, 4.65)) ** 2 * (0.81 + 0.18 * Math.sin(s * 10)),
    bend = (u: number) => gust(t() - 0.35 * u),
    x = (u: number) => 330 + u * (440 + 145 * bend(u)),
    y = (u: number) => 310 + u * (157 - 163 * bend(u) + Math.sin(11 * t() - u * 8) * bend(u) * 48),
    edge = (h: number) => steps(37).map((i) => `${x(i / 36)} ${y(i / 36) + h}`),
    strip = (a: number, b: number) => `M${edge(a).join(" ")} L${edge(b).reverse().join(" ")}Z`,
    motion = () => 0.52 * gust(t()) + 0.48 * bend(1);
  return (
    <>
      <svg viewBox="0 0 1280 720" style={canvas}>
        <rect width={1280} height={720} fill="#9bd9de" />
        <circle cx={1050} cy={256} r={136} fill={yellow} />
        <path d="M0 497Q200 445 445 560T970 501T1350 400V720H0Z" fill="#439e9b" />
        <path d="M0 571Q215 494 584 609T1300 525V720H0Z" fill="#086373" />
        <path d="M0 630Q210 555 500 661T1310 608V720H0Z" fill={ink} />
        <path d="M321 243V732" stroke={ink} stroke-width={18} />
        <circle cx={321} cy={237} r={19} fill={ink} />
        <path d={strip(-45, 181)} fill={red} />
        <For each={[6, 84]}>{(h) => <path d={strip(h, h + 26)} fill={milk} />}</For>
        <path d={strip(167, 181)} fill="#cd2e21" />
        <path d="M341 269V485" stroke={milk} stroke-width={3} stroke-dasharray="6 6" />
      </svg>
      <Label number="01" title="Canvas" note="Two gusts, one length of cloth." />
      <sound
        src={foley("cloth", { texture: weave, noise: 0.044 })}
        drive={{ motion: motion(), pressure: 0.55 + 0.45 * motion() }}
        space={{ pan: 0.1 * motion() }}
      />
      <sound
        src={foley({ noise: 0.032, hz: 460, seed: 32 })}
        drive={{ motion: 0.08 + 0.7 * gust(t() + 0.1) }}
      />
    </>
  );
}

// Progress is the length already torn. The two halves can move without ripping again.
function Paper(props: { length?: number; sheet?: number }) {
  const t = time(),
    tear = () => props.length ?? 0.4 * ramp(t(), 0.4, 1.5) + 0.6 * ramp(t(), 2.55, 4.12),
    pull = () => (props.length === undefined ? smooth(ramp(t(), 4.12, 4.88)) : 0),
    edge = (side: number) =>
      steps(92)
        .map((i) => {
          const u = i / 91;
          const x = 808 + Math.sin(6 * u) * 22 + Math.sin(i * 13.17) * 6 + Math.cos(i * 17) * 4;
          return `${x + side * 119 * Math.max(0, tear() - u)} ${80 + u * 563}`;
        })
        .join(" ");
  return (
    <>
      <svg viewBox="0 0 1280 720" style={canvas}>
        <rect width={1280} height={720} fill={ink} />
        <For each={[-1, 1]}>
          {(side) => (
            <g
              transform={`translate(${side * 76 * pull()} ${pull() * 33}) rotate(${side * 5 * pull()} 808 500)`}
            >
              <path
                d={`M${808 + side * 333} 80 L${edge(side)} H${808 + side * 333}Z`}
                fill={milk}
              />
              <path d={`M${edge(side)}`} stroke={milk} stroke-width={4} fill="none" />
              <g transform={`translate(${808 + side * 195} 360)`}>
                <circle cy={-120} r={74} fill={side < 0 ? red : yellow} />
                <For each={steps(8)}>
                  {(i) => (
                    <rect
                      x={-82}
                      y={-8 + i * 26}
                      width={164}
                      height={11}
                      fill={side < 0 ? "#16519c" : red}
                    />
                  )}
                </For>
              </g>
            </g>
          )}
        </For>
      </svg>
      <Label
        number="02"
        title="Paper"
        note={
          props.length === undefined
            ? "Tear, hold, then pull apart."
            : "Hold to tear. R for a new sheet."
        }
        color={milk}
      />
      <sound
        src={foley("tear", { seed: props.sheet ?? 1 })}
        drive={{ progress: tear() }}
        space={{ room: 0.09, pan: 0.24 }}
        volume={0.52}
      />
    </>
  );
}

function Hands() {
  const pointer = usePointer(),
    space = useKey("space"),
    [length, setLength] = createSignal(0),
    [sheet, setSheet] = createSignal(1);
  onFrame(() => {
    const v = pointer().down ? 0.16 + 0.7 * ramp(pointer().x, 0, 1280) : space() ? 0.4 : 0;
    setLength((x) => Math.min(1, x + v / 60));
  });
  onKey((key) => {
    if (key === "r") {
      setLength(0);
      setSheet((x) => x + 1);
    }
  });
  // A new sheet gets its own memory of the extent torn.
  return <For each={[sheet()]}>{(id) => <Paper length={length()} sheet={id} />}</For>;
}

// One joint. The rolling texture has no clock for striking the ground.
function Wheel() {
  const t = time(),
    joint = useFactors().floor !== "smooth",
    p = () => ramp(t(), 0.24, 4.76),
    u = () => smooth(p()),
    x = () => 140 + 1000 * u(),
    speed = () => 4 * p() * (1 - p()),
    bump = () => (joint ? 5 * Math.exp(-(((x() - 640) / 15) ** 2)) : 0);
  return (
    <>
      <svg viewBox="0 0 1280 720" style={canvas}>
        <rect width={1280} height={720} fill={yellow} />
        <path d="M0 566H1280V720H0Z" fill="#ff9145" />
        <rect y={566} width={1280} height={25} fill={milk} />
        <path d="M0 591H1280" stroke={ink} stroke-width={5} />
        {joint && (
          <path
            d="M632 566L640 572L648 566L645 588L661 628L655 649L686 720H673L642 649L648 629L634 589Z"
            fill={ink}
          />
        )}
        <ellipse cx={x()} cy={568} rx={96} ry={8} fill={ink} />
        <g
          transform={`translate(${x()} ${437 + bump()}) rotate(${(((x() - 140) / 129) * 180) / Math.PI})`}
        >
          <circle r={129} fill={ink} />
          <circle r={101} fill={milk} />
          <circle r={88} fill={red} />
          <For each={steps(6)}>
            {(i) => <circle cy={-61} r={14} fill={ink} transform={`rotate(${i * 60})`} />}
          </For>
          <circle r={27} fill={ink} />
          <circle r={12} fill={milk} />
          <rect x={-8} y={-125} width={16} height={21} rx={3} fill={yellow} />
        </g>
      </svg>
      <Label
        number="03"
        title="Rubber"
        note={joint ? "One joint in the floor." : "A smooth floor."}
      />
      <sound
        src={foley("roll")}
        volume={0.73}
        drive={{ motion: speed() }}
        space={{ pan: u() * 1.6 - 0.8 }}
      />
      {joint && (
        <sound
          src={foley("impact", { resonance: 192, decay: 0.017 })}
          align={{ at: 2.5 * 48000 }}
          volume={0.14}
        />
      )}
    </>
  );
}

// The siren keeps sounding behind the building. The optional travel delay adds Doppler.
function Street() {
  const t = time(),
    z = () => 17 * (t() - 2.5),
    distance = () => Math.hypot(4, z()),
    x = () => 640 + z() * 21,
    wall = () => smooth(ramp(x(), 888, 1012));
  return (
    <>
      <svg viewBox="0 0 1280 720" style={canvas}>
        <rect width={1280} height={720} fill="#183968" />
        <circle cx={787} cy={158} r={72} fill={milk} />
        <For each={steps(13)}>
          {(i) => (
            <g transform={`translate(${i * 103} ${249 + Math.sin(i * 31) * 76})`}>
              <rect width={97} height={400} fill={i % 2 ? "#2c5190" : ink} />
              <For each={steps(9)}>
                {(j) => (
                  <rect
                    x={15 + (j % 3) * 24}
                    y={22 + Math.floor(j / 3) * 44}
                    width={14}
                    height={22}
                    fill={(i + j) % 4 ? "#3662a1" : yellow}
                  />
                )}
              </For>
            </g>
          )}
        </For>
        <rect y={501} width={1280} height={219} fill={ink} />
        <path d="M0 607H1280" stroke="#657796" stroke-width={7} stroke-dasharray="78 66" />
        <g transform={`translate(${x()} 518)`}>
          <circle cy={-112} r={75} fill={red} opacity={0.11 + 0.1 * Math.sin(t() * 18)} />
          <rect
            x={-18}
            y={-124}
            rx={6}
            width={36}
            height={18}
            fill={Math.sin(t() * 18) > 0 ? milk : red}
          />
          <path d="M-124 0V-109H43L88 -58L127 -42V0Z" fill={red} />
          <path d="M11 -96H37L72 -56H11Z" fill={ink} />
          <path d="M-124 -24H127" stroke={milk} stroke-width={10} />
          <path d="M-62 -90V-42M-86 -66H-38" stroke={milk} stroke-width={14} />
          <For each={[-74, 76]}>
            {(a) => (
              <g transform={`translate(${a} 0)`}>
                <circle r={25} fill="#090e1e" />
                <circle r={12} fill={milk} />
              </g>
            )}
          </For>
        </g>
        <path d="M953 75H1320V720H953Z" fill="#0a1228" />
        <For each={steps(5)}>
          {(i) => (
            <rect
              x={1000}
              y={127 + i * 106}
              width={236}
              height={58}
              fill={i === 1 ? yellow : "#162947"}
            />
          )}
        </For>
      </svg>
      <Label
        number="04"
        title="Siren"
        note="Approach, pass, disappear behind a wall."
        color={milk}
      />
      <sound
        src={foley("siren")}
        volume={0.49}
        space={{
          pan: z() / distance(),
          distance: distance(),
          occlusion: wall(),
          room: 0.19,
          travel: true,
        }}
      />
      <sound src={foley({ noise: 0.034, hz: 640 })} space={{ room: 0.25 }} />
    </>
  );
}

// An optional editorial layer that anticipates the last pull and lands on the cut.
function Accent() {
  const t = time(),
    rise = () => smooth(ramp(t(), 0, 0.7));
  return (
    <>
      <sound
        src={foley({ noise: 0.15, hz: 1200 })}
        drive={{ motion: rise() * (1 - ramp(t(), 0.7, 0.78)), pitch: 0.3 + 3 * rise() }}
      />
      <sound
        src={foley("impact", { resonance: 76, decay: 0.14, grit: 0.08, hz: 300 })}
        volume={0.29}
        align={{ at: 0.7 * 48000 }}
        space={{ room: 0.48 }}
      />
    </>
  );
}

export default useFactors().play === "paper"
  ? game({ width: 1280, height: 720, view: Hands })
  : film({
      width: 1280,
      height: 720,
      fps,
      frames: 20 * fps,
      lufs: -18,
      view: () => (
        <>
          <Part frames={5 * fps}>
            <Wind />
          </Part>
          <Part from={5 * fps} frames={5 * fps}>
            <Paper />
          </Part>
          <Part from={10 * fps} frames={5 * fps}>
            <Wheel />
          </Part>
          <Part from={15 * fps} frames={5 * fps}>
            <Street />
          </Part>
          {useFactors().edit === "bold" && (
            <Part from={9.3 * fps} frames={2 * fps}>
              <Accent />
            </Part>
          )}
        </>
      ),
    });

// Learned from a jacket swish with raea foley cloth.wav --texture --json (takes[0].texture).
const weave = {
  bands: [
    [53, 68, 83, 84, 87, 131, 94, 51, 35, 26, 23, 24, 26, 25],
    [32, 26, 24, 21, 25, 33, 45, 59, 68, 76, 85, 102, 118, 110],
    [140, 96, 70, 52, 40, 35, 36, 37, 41, 45, 53, 65, 73, 79],
    [23, 21, 19, 22, 31, 50, 71, 88, 90, 83, 81, 89, 97, 83],
    [39, 35, 38, 46, 64, 92, 103, 83, 64, 59, 60, 68, 74, 66],
    [83, 64, 54, 40, 34, 31, 34, 38, 46, 58, 73, 93, 105, 114],
    [173, 111, 76, 55, 43, 34, 28, 25, 25, 28, 33, 41, 46, 47],
    [107, 70, 54, 44, 42, 49, 62, 64, 60, 61, 65, 74, 82, 76],
  ],
  activity: [181, 57, 17, 79, 92, 13, 35, 85],
  next: [
    [0, 0, 0, 0, 0, 0, 1, 1],
    [0, 41, 1, 3, 0, 4, 0, 3],
    [0, 0, 7, 0, 0, 8, 1, 2],
    [0, 3, 0, 21, 2, 1, 0, 0],
    [2, 0, 0, 1, 5, 0, 0, 1],
    [0, 8, 4, 1, 1, 26, 1, 2],
    [0, 0, 5, 0, 0, 1, 7, 0],
    [0, 0, 2, 1, 1, 2, 3, 3],
  ],
};
