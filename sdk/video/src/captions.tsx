// <Captions>: a cut's captions from its words, built in (raea docs/check.feature: a rule built into a component can't
// be broken, so its check is a backstop). The words are the edit's own (useWords: what's left after the cut, in this
// Sequence's frames), so a caption never says what isn't heard, and never lags a trim. They are grouped as approved
// pieces group them, drawn in the brand's caption style, inside a Region (the safe area, clear of the face and the
// platforms' buttons), and marked as captions for a layered export. Everything about the look can be changed.
import type { CSSProperties, ReactNode } from "react";
import { useClockState, useCurrentFrame, type TimelineWord } from "@raea/app/clock";
import { Region, type RegionName } from "./region";
import { useWordSource } from "./words";

export interface CaptionsProps {
  /** the band they sit in (Region): "bottom" by default, "top" when something owns the bottom */
  region?: RegionName;
  /** the cut's words, in frames on its clock, when the edit's own (useWords, from the words.json `raea cut` writes) aren't
   *  this cut's: an edit holding several cuts passes each its words (12-05: agents with six cuts in one edit wrote their
   *  own captions at a typed top, in the app's zones, for want of this) */
  said?: readonly TimelineWord[];
  /** the most words a caption holds (3) */
  words?: number;
  /** a pause longer than this many frames starts a new caption (8) */
  pause?: number;
  /** how a misheard word is written on screen, keyed by how the transcript has it, case ignored ({ "acme": "ACME" }) */
  fix?: Record<string, string>;
  /** the size in px at 1080 wide, scaled with the frame's width (84; never under 60) */
  size?: number;
  /** light the word being said in the brand's accent (true) */
  accent?: boolean;
  /** Ease each phrase into place over 120 ms. On for portrait Clip captions unless styled with a class or transform. */
  motion?: boolean;
  /** merged over the caption's own style */
  style?: CSSProperties;
  /** Tailwind or CSS classes on the caption */
  className?: string;
  /** draws one caption yourself: its words, and which one is being said (-1 between words) */
  children?: (words: TimelineWord[], saying: number) => ReactNode;
}

/** The edit's words in captions: a new one after `max` words, after a word ending in punctuation, and after a pause of
 *  more than `pause` frames. */
export function groupWords(words: TimelineWord[], max = 3, pause = 8): TimelineWord[][] {
  const groups: TimelineWord[][] = [];
  for (const w of words) {
    const g = groups[groups.length - 1];
    const prev = g?.[g.length - 1];
    if (!g || g.length >= max || /[.,?!;:]$/.test(prev!.text) || w.from - prev!.to > pause) groups.push([w]);
    else g.push(w);
  }
  return groups;
}

/** The caption on screen at frame `f`: from its first word until the next starts, or `pause` frames after its last. */
export function captionAt(groups: TimelineWord[][], f: number, pause = 8): number {
  return groups.findIndex((g, n) => f >= g[0].from && f < Math.min(groups[n + 1]?.[0].from ?? Infinity, g[g.length - 1].to + pause));
}

const spell = (fix: Record<string, string> | undefined, text: string) => {
  if (!fix) return text;
  const bare = text.replace(/[.,?!;:]+$/, "");
  const said = fix[bare] ?? fix[bare.toLowerCase()];
  return said === undefined ? text : said + text.slice(bare.length);
};

/** Captions of everything said in the edit, in the brand's caption style, in a safe band. */
export function Captions({ region = "bottom", said, words: max = 3, pause = 8, fix, size = 84, accent = true, motion, style, className, children }: CaptionsProps) {
  const f = useCurrentFrame();
  const { width, height, fps } = useClockState("Captions").config;
  const own = useWordSource("Captions");
  // no words anywhere is a mistake, said at once: a caption track that drew nothing shipped four cuts uncaptioned (12-09,
  // round 112). Inside a <Clip> with nothing said (a B-roll clip, a pause) it draws nothing, as it should
  if (!said && own.source === "none") throw new Error("Captions has no words: place it inside a <Clip> (take() gives the clip its take's words), or pass said");
  const groups = groupWords([...(said ?? own.words)], max, pause);
  const i = captionAt(groups, f, pause);
  const g = i < 0 ? null : groups[i].map((w) => ({ ...w, text: spell(fix, w.text) }));
  const saying = g ? g.findIndex((w) => f >= w.from && f < Math.max(w.to, w.from + 4)) : -1;
  const px = Math.max(60, size) * (width / 1080);
  // a band too small for a line (the face fills it) is refused and draws nothing; the captions then go at the bottom of
  // the whole safe area instead, so no word goes uncaptioned (12-05: a close shot's bottom band was refused, and a
  // clip played with no captions while the ones round it ran)
  const held: { band?: boolean } = {};
  // Phrase time is local to the edited clip. Keep the text readable from frame one,
  // including when the caller draws the words itself or the safe band changes.
  const animate = motion ?? (own.source === "clip" && width < height && !said && !className);
  const progress = g ? Math.min(1, Math.max(0, (f - g[0].from) / (fps * 0.12))) : 1;
  const entry = animate && progress < 1 && !style?.transform
    ? { ...style, transform: `scale(${1 - 0.055 * (1 - progress) ** 3})` }
    : style;
  const line = (
    <CaptionLine g={g} saying={saying} px={px} accent={accent} style={entry} className={className}>
      {children}
    </CaptionLine>
  );
  return (
    <>
      <Region name={region} style={{ display: "flex", flexDirection: "column", justifyContent: region === "top" ? "flex-start" : "flex-end", alignItems: "center" }}>
        <Held held={held}>{line}</Held>
      </Region>
      <Region name="full" style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
        <Unheld held={held}>{line}</Unheld>
      </Region>
    </>
  );
}

/** marks that its band drew (a refused Region draws no children) */
function Held({ held, children }: { held: { band?: boolean }; children: ReactNode }) {
  held.band = true;
  return <>{children}</>;
}
/** draws only when the band before it was refused */
function Unheld({ held, children }: { held: { band?: boolean }; children: ReactNode }) {
  return held.band ? null : <>{children}</>;
}

function CaptionLine({ g, saying, px, accent, style, className, children }: { g: TimelineWord[] | null; saying: number; px: number; accent: boolean; style?: CSSProperties; className?: string; children?: CaptionsProps["children"] }) {
  return (
    <>
      {g ? (
        <div
          data-raea-role="caption"
          className={className}
          style={{
            maxWidth: "100%",
            textAlign: "center",
            fontFamily: "var(--brand-font-heading, var(--brand-font, inherit))",
            fontWeight: 800,
            fontSize: px,
            lineHeight: 1.05,
            // white on the plate, never the brand's text colour: a website's text is dark on light, and 12-05's client D kit
            // (--brand-text #000) put black words on the black plate. The render manifest records this colour, so it's
            // the one the contrast check measures; a brand's `style` restyles it
            color: "#fff",
            // a dark plate under the line: the words hold 3:1 over a white wall, a sky or a lit window. A shadow alone
            // darkened only the letters' edges, and 12-05's street cuts read 2.4-2.9:1 over bright walls. The brand's
            // `style` restyles it (its colour, or a darker one); 60% black keeps white 5.7:1 and the accent yellow 4:1
            // over pure white. A colour, not var(--x, fallback): 12-05's renders drew no plate from the var
            background: "rgba(0,0,0,0.6)",
            padding: `${Math.round(px * 0.06)}px ${Math.round(px * 0.28)}px`,
            borderRadius: Math.round(px * 0.16),
            textShadow: "0 0 2px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.8)",
            overflowWrap: "break-word",
            ...style,
          }}
        >
          {children
            ? children(g, saying)
            : g.map((w, j) => (
                <span key={j} style={accent && j === saying ? { color: "#ffd400" } : undefined}>
                  {w.text + (j < g.length - 1 ? " " : "")}
                </span>
              ))}
        </div>
      ) : null}
    </>
  );
}
