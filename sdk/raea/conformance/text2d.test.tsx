// Bevy's own Text2d among a Canvas3D's 2D parts (bevy_sprite::text2d, raea-sys-sprite's text2d.rs): its sections, with
// each <TextSpan> a section of its own, reach its Shape2D row, placed from the frame's centre with +Y up; outside a
// Canvas3D it is refused.
import { describe, expect, test } from "bun:test";
import { Canvas3D } from "raea/3d";
import { Text2d, TextSpan } from "raea/sprite";
import { Transform } from "raea/transform";
import { renderFrame } from "../src/test";

const at = { frame: 0, width: 320, height: 240, fps: 30, durationInFrames: 30 };
const html = (el: React.ReactElement) => renderFrame(<Canvas3D layered>{el}</Canvas3D>, at);

describe("Text2d", () => {
  test("its own text and its spans are sections of the row, with Bevy's defaults where left out", () => {
    const out = html(<Text2d transform={Transform.fromXyz(-100, 50, 2)} font_size={30} shadow>Repeat <TextSpan weight={700} underline>On</TextSpan></Text2d>);
    for (const s of ["&quot;text&quot;:&quot;Repeat &quot;", "&quot;size&quot;:30", "&quot;text&quot;:&quot;On&quot;", "&quot;size&quot;:20", "&quot;weight&quot;:700", "&quot;underline&quot;:true", "&quot;justify&quot;:&quot;Left&quot;", "&quot;offset&quot;:[4,-4]"]) expect(out).toContain(s);
    // the frame's centre is the origin and +Y is up: (-100, 50) of a 320 x 240 frame is (60, 70) from its top left
    for (const s of ["&quot;x&quot;:60", "&quot;y&quot;:70", "&quot;z&quot;:2"]) expect(out).toContain(s);
  });
  test("what Bevy's Text2d can't take is refused, and so is one outside a Canvas3D", () => {
    expect(() => html(<Text2d justify={"Middle" as "Center"}>x</Text2d>)).toThrow(/justify is Left/);
    expect(() => html(<Text2d bounds={[0, null]}>x</Text2d>)).toThrow(/bounds is TextBounds/);
    expect(() => html(<Text2d><TextSpan>a</TextSpan>b</Text2d>)).toThrow(/own text comes before/);
    expect(() => html(<Text2d font_size={0}>x</Text2d>)).toThrow(/font_size is px/);
    expect(() => renderFrame(<Text2d>x</Text2d>, at)).toThrow(/inside the <Canvas3D>/);
  });
});
