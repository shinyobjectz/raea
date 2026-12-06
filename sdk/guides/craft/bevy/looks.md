# Looks: written for the piece, as its own shaders

A look (painted, drawn, pixel art, printed, a camcorder tape, anything that isn't the plain lit frame) is written for
the piece it's in, as the project's own effect, from its brief and its references. Don't reach for a style by name:
work out what this piece needs, and write that.

## What to do

1. **Name what the reference does, not what it's called.** Before any code, write down the look's parts, each one
   something a shader can do:
   - **value**: how light falls into tones (smooth, two flat bands, three with a hard terminator, a dither);
   - **colour**: the palette, and how a surface's own colour meets the light's (multiplied, replaced, snapped to a set);
   - **edges**: lines or none, where they come from (silhouettes in depth, creases in the normal, a step in light),
     how thick, whether they wander and how often (on twos, fixed);
   - **texture**: grain, paper, halftone dots, scanlines, brush strokes, and whether it sits on the screen or on the
     surfaces (screen grain swims when the camera moves, world texture stays put);
   - **what stays out**: a page on a screen, the type, a hero object (composition passes, `bevy/post`).
2. **Put each part where it belongs.** Something that depends on a surface's light, normal or own colour goes on the
   surface (a `lit` or `surface` hook). Something that depends on the frame's neighbours (edges, grain, dots, a
   palette snap, blur) goes in a frame pass. Most looks are one surface shader and one or two passes.
3. **Make it a look with `defineLook`** (`raea/post_process`), in the project's `components/look/` (or the
   workspace's `shared/components/` when several of its projects share it), with props for what a shot may change.
   Every shot places it once, inside the Canvas3D, so the piece holds one look.
4. **Check it held.** Render stills at three moments (`raea render EDIT.tsx --at ...`), a moving shot for anything on
   the screen that should stay on the surfaces, and hold a frame (`raea light steady`) under traced light.

## defineLook

```tsx
const Chalk = defineLook<{ dust?: number }>({
  name: "chalk",
  defaults: { dust: 0.2 },
  surface: (p, at) => ({ wesl: SURFACE, uniforms: { dust: p.dust! } }),     // on every lit surface
  frame: (p, at) => [{ wesl: EDGES, prepass: { depth: true }, uniforms: { size: [at.width, at.height] } }],
  effects: () => <ToneMapping mode="none" />,                               // the effects it sets with them
});
// in a shot: <Chalk dust={0.35} />
```

- `surface`: one shader over every lit standard surface that has none of its own (meshes, Models, Characters). Its
  source defines `fn surface(in: VertexOutput, pbr: ptr<function, PbrInput>)` (before lighting: base colour, normal,
  roughness, emissive) and/or `fn lit(in: VertexOutput, pbr: PbrInput, color: vec4<f32>) -> vec4<f32>` (after it:
  band the lit colour, tint it, quantise it). `uniforms` (up to 16) are read as `u_NAME()`, `textures` (up to 4) as
  `tex_NAME`/`samp_NAME`. One surface can also take its own: `<MeshStandardMaterial shader={{ wesl }} />`, or
  `<ExtendedMaterial base={<StandardMaterial />} extension={<ShaderExtension wesl />} />` (`raea/pbr`).
- `frame`: passes over the whole frame, in order. Each source defines `fn shade(in: FullscreenVertexOutput) ->
  vec4<f32>` and reads `frame(uv)` (the frame so far), `u_NAME()`, `tex_NAME`, and with `prepass` `depth(uv)` (metres,
  1e30 where nothing was drawn) and `normal(uv)` (world space); `in.position.xy` is the pixel. `at: "before-tonemap"`
  works on the HDR light, the default after on display colours. A pass can also be a file read as written
  (`file: staticFile("look/edges.wesl")`).
- `effects`: what else the look sets: `<ToneMapping mode="none" />` when its passes decide the final colours,
  `<Grade>`, `<Outline>`, `<Bloom>`, `<Fog>` (`bevy/post`).
- Every one of them is a function of the look's props and `at` (`frame`, `fps`, `time`, `width`, `height`), so a
  look can move: a line that wanders on twos, grain that changes each frame, a palette that turns at a cut.

## Example: bands on the surfaces, a line from depth, grain on the paper

Not a look to reuse: it shows where each part goes.

```tsx
import { Composition, registerRoot, useCurrentFrame } from "raea";
import { ToneMapping } from "raea/3d";
import { defineLook } from "raea/post_process";
import { StandardMaterial } from "raea/pbr";
import { Mesh3d, Sphere, Cuboid } from "raea/mesh";
import { DirectionalLight } from "raea/light";
import { Camera3d } from "raea/camera";
import { Transform } from "raea/transform";

// on the surface: the lit colour in three flat tones of the surface's own colour
const BANDS = `
fn lit(in: VertexOutput, pbr: PbrInput, color: vec4<f32>) -> vec4<f32> {
  let base = pbr.material.base_color.rgb;
  let l = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722)) / max(dot(base, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
  let tone = select(select(u_dark(), u_mid(), l > 0.25), 1.0, l > 0.7);
  return vec4(base * tone, color.a);
}`;

// over the frame: a line where the depth jumps, and a grain that changes each frame
const INK = `
fn shade(in: FullscreenVertexOutput) -> vec4<f32> {
  let px = 1.0 / u_size();
  let d = depth(in.uv);
  let jump = max(abs(depth(in.uv + vec2(px.x, 0.0)) - d), abs(depth(in.uv + vec2(0.0, px.y)) - d));
  var c = frame(in.uv).rgb;
  if jump > d * 0.04 { c = u_line().rgb; }
  let g = fract(sin(dot(floor(in.position.xy) + u_seed(), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  return vec4(c + g * u_grain(), 1.0);
}`;

const Print = defineLook<{ line?: string; grain?: number }>({
  name: "print",
  defaults: { line: "#2a2420", grain: 0.04 },
  surface: { wesl: BANDS, uniforms: { dark: 0.45, mid: 0.75 } },
  frame: (p, at) => [{ wesl: INK, prepass: { depth: true }, uniforms: { size: [at.width, at.height], line: p.line!, grain: p.grain!, seed: at.frame % 97 } }],
  effects: () => <ToneMapping mode="none" />,
});

function Shot() {
  const f = useCurrentFrame();
  return (
    <>
      <Camera3d transform={Transform.fromXyz(Math.sin(f / 60) * 4, 2, 5).lookingAt([0, 0.6, 0])} />
      <Print grain={0.05} />
      <DirectionalLight transform={Transform.fromXyz(-3, 5, 2).lookingAt([0, 0, 0])} illuminance={3000} shadow_maps_enabled />
      <Mesh3d transform={Transform.fromXyz(0, 0.8, 0)}><Sphere radius={0.8} /><StandardMaterial base_color="#d9663b" /></Mesh3d>
      <Mesh3d><Cuboid half_size={[4, 0.05, 4]} /><StandardMaterial base_color="#e8dcc4" /></Mesh3d>
    </>
  );
}
registerRoot(() => <Composition id="shot" component={Shot} width={1280} height={720} fps={30} durationInFrames={120} />);
```

## Common mistakes

- Reaching for a style by name ("make it Ghibli", "toon it"): name what it does (step 1) and write that.
- A look's grain or paper on the screen in a moving shot: it swims. Put texture that belongs to the world on the
  surfaces (a `surface` hook reading world position), and keep screen grain for what really is on the film.
- Bands from the frame's brightness in a pass: a dark red and a lit blue land in the same band. Band each surface's
  own light, in its `lit` hook, against its own colour.
- Edges from colour: texture and shadows draw lines too. Take them from depth (silhouettes) and normals (creases).
- A look written into one shot's file: the next shot drifts. Keep the shaders in `components/look/` and the numbers in
  one place.
- A look kept in raea or copied from another piece: looks belong to pieces. If a look needs something a pass or a
  surface shader can't read, that input is what raea should add (docs/looks.feature LK2).
