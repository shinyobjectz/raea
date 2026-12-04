// Safe defaults (12-04, round 22): text kept out of the app's UI zones by default, and a talking clip's ends moved off
// words, so the floor's safe-area rule and the sound pack's edit points (sdk/goal packs/sound.ts) aren't broken in the
// first place.
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { AbsoluteFill, Region, SafeArea, Sequence, Series, Video, snapClip, uiZones, useRegion, useUiZones } from "../src";
import { forgetTakeWords, takeWordsFiles } from "@raea/video/snap";
import { renderFrame } from "../src/test";

const base = { fps: 30, width: 1080, height: 1920, durationInFrames: 300, frame: 0 };
const attr = (html: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(html)?.[1];
let got: any;
function Ask({ f }: { f: () => any }) { got = f(); return null; }

describe("uiZones: the floor's zones (apps/check/text/src/lib.rs)", () => {
  test("9:16 at 1080 x 1920, and each platform's", () => {
    expect(uiZones(1080, 1920)).toEqual({ top: 220, right: 140, bottom: 420, left: 60 });
    expect(uiZones(1080, 1920, { platform: "tiktok" })).toEqual({ top: 108, right: 120, bottom: 320, left: 60 });
    expect(uiZones(1080, 1920, { platform: "reels" })).toEqual({ top: 210, right: 84, bottom: 310, left: 60 });
    expect(uiZones(1080, 1920, { platform: "shorts" })).toEqual({ top: 120, right: 96, bottom: 300, left: 60 });
  });
  test("scaled with the width, and by shape", () => {
    const z = uiZones(720, 1280);
    expect(z.top).toBeCloseTo(220 * (720 / 1080), 9);
    expect(z.bottom).toBeCloseTo(280, 9);
    expect(uiZones(1080, 1350)).toEqual({ top: 110, right: 60, bottom: 170, left: 60 });
    expect(uiZones(1080, 1080)).toEqual({ top: 70, right: 60, bottom: 120, left: 60 });
    expect(uiZones(1920, 1080)).toEqual({ top: 120, right: 60, bottom: 120, left: 60 });
  });
  test("useUiZones reads the composition's size", () => {
    renderFrame(<Ask f={() => useUiZones()} />, base);
    expect(got).toEqual({ top: 220, right: 140, bottom: 420, left: 60 });
  });
});

describe("text keeps out of the UI zones by default", () => {
  test("a Region's bands start under the top zone, end over the bottom one and clear the right-hand buttons", () => {
    renderFrame(<Region name="bottom"><Ask f={() => useRegion()} /></Region>, base);
    // 0.55 H to 1920 - 420; across: 65 from the left (the margin), 140 from the right (the zone)
    expect(got.y).toBeCloseTo(1056, 6);
    expect(got.y + got.h).toBeCloseTo(1500, 6);
    expect(got.x).toBe(65);
    expect(got.x + got.w).toBe(940);
    renderFrame(<Region name="top"><Ask f={() => useRegion()} /></Region>, base);
    expect(got.y).toBe(220);
  });
  test("keepOut={false} places it there on purpose: the older bands", () => {
    renderFrame(<Region name="full" keepOut={false}><Ask f={() => useRegion()} /></Region>, base);
    expect(got.y).toBeCloseTo(153.6, 6);
    expect(got.y + got.h).toBeCloseTo(1536, 6);
    expect(got.w).toBe(950);
  });
  test("a platform's zones, and perception's safe area over them", () => {
    renderFrame(<Region name="full" platform="tiktok"><Ask f={() => useRegion()} /></Region>, base);
    expect(got.y).toBe(108);
    expect(got.y + got.h).toBe(1600);
    renderFrame(<Region name="full"><Ask f={() => useRegion()} /></Region>, { ...base, perception: { safe: { top: 300, bottom: 1400 } } });
    expect(got.y).toBe(300);
    expect(got.y + got.h).toBe(1400);
  });
  test("SafeArea is a layer inset by the zones", () => {
    const html = renderFrame(<SafeArea><div>Save 20% today</div></SafeArea>, base);
    expect(html).toContain("left:60px");
    expect(html).toContain("top:220px");
    expect(html).toContain("width:880px");
    expect(html).toContain("height:1280px");
    expect(html).toContain("--ui-right:140px");
  });
});

// a take's words, as raea words writes them: a pause after "first", two words that run together ("have" "found"),
// and two speakers over each other ("nervous" under "yeah")
const W = [
  ["So", 10.0, 10.2], ["first", 10.2, 10.6], ["we", 11.2, 11.35], ["have", 11.35, 11.53], ["found", 11.53, 11.8], ["it", 11.8, 11.95],
  ["are", 20.0, 20.15], ["you", 20.15, 20.25], ["nervous", 20.25, 20.79], ["yeah", 20.45, 21.17], ["fine", 22.0, 22.4],
].map(([text, s, e]) => ({ text: text as string, start: s as number, end: e as number }));

describe("snapClip: both ends in gaps, the clip moved whole", () => {
  test("an in inside a word moves to the nearest gap; the clip keeps its length", () => {
    // in at 10.5 cuts "first" (10.2-10.6): its gap after, 0.08 s before "we", is 0.62 s on, past the 0.4 s limit;
    // the gap before it is at 10.2 (it runs on from "So"): -0.3 s
    const s = snapClip(W, 10.5, 11.0);
    expect(s.by).toBeCloseTo(-0.3, 6);
    expect(s.moved[0]).toMatchObject({ edge: "in", word: "first" });
    expect(s.left).toEqual([]);
  });
  test("a split between two clips inside a word moves both to the same boundary", () => {
    // "have" 11.35-11.53 runs into "found": a cut at 11.45 goes to 11.53 for the clip that ends there and the one
    // that starts there, so nothing plays twice or not at all
    const a = snapClip(W, 10.9, 11.45);
    const b = snapClip(W, 11.45, 13.0);
    expect(a.by).toBeCloseTo(0.08, 6);
    expect(b.by).toBeCloseTo(0.08, 6);
  });
  test("a cut on a boundary where words run together is tight, not cut (the sound pack warns): it stays", () => {
    expect(snapClip(W, 10.9, 11.5).by).toBe(0);
  });
  test("an out inside a word, with its in clear", () => {
    const s = snapClip(W, 9.5, 11.9);
    // out at 11.9 cuts "it" (11.8-11.95): its start, where "found" runs into it, is -0.1 s, but 0.08 s after it, in a
    // gap, is +0.13 s, and a gap is cleaner than a boundary between words
    expect(s.by).toBeCloseTo(0.13, 6);
    expect(s.moved).toEqual([expect.objectContaining({ edge: "out", word: "it" })]);
  });
  test("ends clear of words stay where they are", () => {
    expect(snapClip(W, 10.8, 13.0)).toEqual({ by: 0, moved: [], left: [] });
    expect(snapClip(W, 10.8, Infinity)).toEqual({ by: 0, moved: [], left: [] });
  });
  test("speech with no gap within 0.4 s (people over each other): it stays, and says the end it couldn't clear", () => {
    const over = [["one", 0, 1.0], ["two", 0.9, 2.0], ["three", 1.9, 3.0]].map(([text, s, e]) => ({ text: text as string, start: s as number, end: e as number }));
    const s = snapClip(over, 0, 1.5);
    expect(s.by).toBe(0);
    expect(s.left).toEqual([{ edge: "out", at: 1.5, word: "two" }]);
  });
});

describe("a Video on a talking take snaps", () => {
  const words = JSON.stringify(W.map((w) => ({ text: w.text, start_ms: Math.round(w.start * 1000), end_ms: Math.round(w.end * 1000) })));
  const asked: string[] = [];
  let warn: ReturnType<typeof spyOn>;
  beforeEach(() => {
    forgetTakeWords();
    asked.length = 0;
    (globalThis as any).__raea_call = (name: string, json: string) => {
      if (name !== "asset.read") throw new Error(`no ${name} here`);
      const { path } = JSON.parse(json);
      asked.push(path);
      if (path !== "/media/take01.words.json") throw new Error(`asset ${path}: not found`);
      return JSON.stringify({ path, base64: btoa(words) });
    };
    warn = spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    delete (globalThis as any).__raea_call;
    warn.mockRestore();
    forgetTakeWords();
  });
  // a clip from 10.5 s for 15 frames, placed in the edit's tree: its in cuts "first"
  const clip = (props: object = {}, frame = 0) =>
    renderFrame(<AbsoluteFill><Sequence from={0} durationInFrames={15}><Video src="/media/take01.mp4" startFrom={10.5 * 30} endAt={10.5 * 30 + 15} {...props} /></Sequence></AbsoluteFill>, { ...base, frame });

  test("its ends move off words, its length kept, and the log says so once", () => {
    const html = clip();
    expect(Number(attr(html, "data-start-from"))).toBeCloseTo((10.5 - 0.3) * 30, 6);
    expect(Number(attr(html, "data-end-at"))).toBeCloseTo((10.5 - 0.3) * 30 + 15, 6);
    expect(Number(attr(html, "data-source-time"))).toBeCloseTo(10.2, 6);
    expect(Number(attr(html, "data-raea-snapped"))).toBeCloseTo(-0.3, 6);
    clip({}, 5);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("cut “first”");
    expect(String(warn.mock.calls[0][0])).toContain("300 ms earlier");
  });
  test("snap={false}, a muted clip and a sped one play as given", () => {
    for (const p of [{ snap: false }, { muted: true }, { playbackRate: 2 }]) {
      expect(Number(attr(clip(p), "data-start-from"))).toBe(10.5 * 30);
    }
  });
  test("a Video inside a component of your own is out of the edit's reach: as given, or moved on its own with snap", () => {
    const Mine = (p: object) => <Video src="/media/take01.mp4" startFrom={10.5 * 30} endAt={10.5 * 30 + 15} {...p} />;
    const at = (p: object) => Number(attr(renderFrame(<AbsoluteFill><Sequence durationInFrames={15}><Mine {...p} /></Sequence></AbsoluteFill>, base), "data-start-from"));
    expect(at({})).toBe(10.5 * 30);
    expect(at({ snap: true })).toBeCloseTo((10.5 - 0.3) * 30, 6);
  });
  test("clips of one take that play on from each other move together, so the take plays on unbroken", () => {
    // 10.85-11.45 then 11.45-12.5 of the same take, split only to reframe: the join at 11.45 is inside "have", but it's
    // no edit. Alone, each would move to clear it; together, by what clears the stretch's own ends
    // (10.85 and 12.517 are in gaps): not at all
    const html = renderFrame(
      <AbsoluteFill>
        <Series>
          <Series.Sequence durationInFrames={18}><Video src="/media/take01.mp4" startFrom={10.85 * 30} style={{ objectPosition: "20% 50%" }} /></Series.Sequence>
          <Series.Sequence durationInFrames={32}><Video src="/media/take01.mp4" startFrom={11.45 * 30} style={{ objectPosition: "80% 50%" }} /></Series.Sequence>
        </Series>
      </AbsoluteFill>,
      { ...base, frame: 20 },
    );
    expect(Number(attr(html, "data-start-from"))).toBeCloseTo(11.45 * 30, 6);
    expect(attr(html, "data-raea-snapped")).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });
  test("a stretch whose own ends cut words moves whole: each clip of it by the same amount", () => {
    // Sequences placed by \`from\`, mapped from data: 10.5-11.0 then 11.0-11.6 of the take, its in inside "first" and
    // its out inside "found"
    const clips = [{ at: 0, from: 10.5, to: 11.0 }, { at: 15, from: 11.0, to: 11.6 }];
    const tree = (frame: number) => renderFrame(
      <AbsoluteFill>
        {clips.map((c, i) => (
          <Sequence key={i} from={c.at} durationInFrames={Math.round((c.to - c.from) * 30)}>
            <Video src="/media/take01.mp4" startFrom={Math.round(c.from * 30)} endAt={Math.round(c.to * 30)} />
          </Sequence>
        ))}
      </AbsoluteFill>,
      { ...base, frame },
    );
    const a = Number(attr(tree(0), "data-raea-snapped"));
    const b = Number(attr(tree(20), "data-raea-snapped"));
    expect(a).not.toBe(0);
    expect(a).toBe(b);
    expect(Number(attr(tree(20), "data-start-from"))).toBeCloseTo((11.0 + a) * 30, 6);
  });
  test("a take with no words beside it plays as given", () => {
    const html = renderFrame(<AbsoluteFill><Video src="/media/broll.mp4" startFrom={315} /></AbsoluteFill>, base);
    expect(Number(attr(html, "data-start-from"))).toBe(315);
    expect(asked).toContain("/media/broll.words.json");
  });
  test("in a Series, each clip's own Sequence end is its out", () => {
    // 10.85 s for 18 frames: out 11.45, inside "have"; moved +80 ms to the boundary with "found"
    const html = renderFrame(
      <Series><Series.Sequence durationInFrames={18}><Video src="/media/take01.mp4" startFrom={10.85 * 30} /></Series.Sequence></Series>,
      base,
    );
    expect(Number(attr(html, "data-start-from"))).toBeCloseTo((10.85 + 0.08) * 30, 6);
  });
});

test("a take's words are looked for beside it, then in footage/", () => {
  expect(takeWordsFiles("/media/Take%2001.mp4")).toEqual(["/media/Take 01.words.json", "/media/Take 01.mp4.words.json", "footage/Take 01.words.json"]);
  expect(takeWordsFiles("/abs/x/take.mov")).toEqual(["/abs/x/take.words.json", "/abs/x/take.mov.words.json"]);
});
