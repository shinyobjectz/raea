# Looking real

What makes a 3D frame read as a photograph instead of a render, in raea's own components, with the numbers measured
on a test set against Cycles (docs/blender-research.md, 2026-11-22). The realistic three.js films people post do the
same four things: light from a real sky, a sun balanced against it, the light that bounces baked by a path tracer,
and a camera's finish. They also start from a reference picture and compare frames to it.

## What to do

- **Light from a sky, not an ambient.** `<Environment src={staticFile("sky.hdr")} intensity rotation background />`
  (a CC0 panorama from Poly Haven, matched to the place) lights every surface from the directions the sky really
  comes from, and every glossy and metal surface reflects it. A flat `<AmbientLight>` is the same grey from
  everywhere: it fills shadows with no direction and gives metal nothing to reflect. That is the "CG look".
- **Balance the sun against the sky.** In direct sun the sun is several times brighter than the whole sky. With a
  panorama at `intensity={0.25}`, a `<DirectionalLight illuminance={45000}>` (warm, `color="#fff1e0"`), and
  `<ToneMapping mode="agx" exposure={-0.8}>`, the test set read as midday sun. With the guides' usual 9,600 lux sun
  against a panorama at 1, the sky swamped the sun and the frame came out hazy and flat.
- **Turn on what a lens and a camera do:** `<AmbientOcclusion quality="high" />`, `<Shadows distance firstCascade>`
  sized to the set, `<DepthOfField focal_distance aperture={2.8}>` inside the `<Camera3d>`, a little `<Bloom intensity={0.08}>`,
  and `<Grade vignette={{ intensity: 0.35, radius: 0.8, smoothness: 3 }} aberration={0.003} />`.
- **Bake the light that bounces.** For a set that doesn't move (a room, a street, a table), Cycles traces it once:
  1. `raea blender open EDIT.tsx --no-window -o out/bl` builds the scene in Blender.
  2. `raea blender run blender/look.py out/bl/EDIT.blend out/bl/look.blend --hdri media/sky.hdr --strength 0.25
     --rotation 0.6` gives it the composition's panorama, with the same values as the `<Environment>`.
  3. `raea blender run blender/lightbake.py out/bl/look.blend media/baked/set.glb` bakes each mesh's light into
     `media/baked/lightmaps/NAME.png` and prints the `<Model>` with a `<Lightmap>` and a `<StandardMaterial
     lightmap_exposure>` for each mesh.
  4. Put that `<Model>` in place of the set's parts. The sun stays live (it is left out of the bake), so a thing that
     moves still casts its shadow and is lit as before.

  The bake carries the sky, every bounce, colour bleeding (warm light under a wooden table) and soft contact
  darkening. raea's raster can't make these alone.
- **The truth to check against:** `raea blender run blender/look.py ... --engine cycles --samples 256 --still
  out/cycles.png` renders the same scene in Cycles with the composition's sky, tone curve and lens. Compare your
  frame to it, and to the reference photo you are matching.
- **Start from a reference.** A photograph or clip of the real thing, with what's in it measured (the lens, the sun's
  height, the materials). Build against it and compare frames side by side or as an overlay, never from memory. The
  films that look real say this decided everything. Without a reference, Elvar's teardown builds "came out as generic
  toys".
- **Real surfaces:** CC0 photo textures (`_diff`, `_nor_gl`, `_arm`; `bevy/materials`), tiled to real size with
  `uv_transform`. Rounded edges catch a highlight that a sharp-cornered `Cuboid` never shows.

## Why

On a table set (concrete floor and wall, wooden table, chrome ball, ceramic vase), flat colours, 1280x720, the RMSE
against the same scene in Cycles was:

| Setup | RMSE against Cycles |
|---|---|
| sun 9,600 lux + `<AmbientLight brightness={150}>` (the guides' usual start) | 0.154 |
| the sky, balanced sun, AO, lens and grade above | 0.074 |
| the same with Cycles' light baked into `<Lightmap>`s | 0.040 |

The shadow under the table shows the difference: black-grey with an ambient, cool from the sky with the panorama,
warm and filled with the light bounced off the wood and floor with the bake, as in Cycles. Measured on the floor in
that shadow (grey, 0 to 1): 0.61 with the panorama alone, 0.70 baked, 0.72 in Cycles. Raster raea fills a shadow only
from the sky; the rest is bounce, which the bake carries (and raealism's GI will, docs/realism.feature). The bake
took 20 s on the Mac for 9 meshes.

## Common mistakes

- An `<AmbientLight>` on top of an `<Environment>`, or on baked meshes: a baked mesh already has its fill, and
  ambient adds a flat grey over it. Leave it out.
- A sun of 9,600 lux under a panorama at full intensity: the sky drowns the sun. Lower the panorama or raise the sun,
  and bring the exposure down.
- Baking a set that moves: the bake is for the static parts. A thing that moves keeps raea's live light.
- Expecting the chrome ball to reflect the table: raster raea reflects the sky panorama only. Cycles shows the scene in
  it; raealism's traced reflections are the plan for that (docs/realism.feature LT9).
- Judging one hero still: check stills across the whole move, and the first and last frames of every shot.
- The scene export to Blender doesn't carry `uv_transform` yet (or the `_arm` maps), so a tiled texture comes out
  stretched in Blender and in a bake of it. Bake with flat colours or untiled textures until it does
  (docs/blender.feature BL41).

## Example: the table set in midday sun

```tsx
import { AbsoluteFill, Composition, registerRoot, staticFile } from "raea";
import { Environment, Sphere, ToneMapping, Bloom, Grade, AmbientOcclusion, Shadows, DepthOfField } from "raea/3d";
import { StandardMaterial } from "raea/pbr";
import { Cuboid, Cylinder, Mesh3d } from "raea/mesh";
import { DirectionalLight } from "raea/light";
import { Transform } from "raea/transform";
import { Camera3d } from "raea/camera";

function Shot() {
  return (
    <AbsoluteFill style={{ background: "#000000" }}>
      <Camera3d transform={Transform.fromXyz(0.9, 1.35, 2.3).lookingAt([0, 0.85, 0])} projection={{ Perspective: { fov: (38 * Math.PI) / 180 } }}>
        <DepthOfField focal_distance={2.5} aperture={2.8} />
      </Camera3d>
      <Environment src={staticFile("kloofendal_48d_partly_cloudy_puresky_1k.hdr")} intensity={0.25} rotation={0.6} background />
      <DirectionalLight transform={Transform.fromXyz(4, 5, 3).lookingAt([0, 0, 0])} illuminance={45000} color="#fff1e0" shadow_maps_enabled />
      <Shadows distance={8} firstCascade={3} mapSize={4096} />
      <AmbientOcclusion quality="high" />
      <ToneMapping mode="agx" exposure={-0.8} />
      <Bloom intensity={0.08} />
      <Grade saturation={1.05} vignette={{ intensity: 0.35, radius: 0.8, smoothness: 3 }} aberration={0.003} />
      <Mesh3d transform={Transform.fromXyz(0, -0.05, 0)}>
        <Cuboid half_size={[6, 0.05, 6]} />
        <StandardMaterial base_color="#9a958c" perceptual_roughness={1} />
      </Mesh3d>
      <Mesh3d transform={Transform.fromXyz(0, 1.5, -1.6)}>
        <Cuboid half_size={[6, 1.5, 0.08]} />
        <StandardMaterial base_color="#9a958c" perceptual_roughness={1} />
      </Mesh3d>
      <Mesh3d transform={Transform.fromXyz(0, 0.74, 0)}>
        <Cuboid half_size={[0.8, 0.025, 0.45]} />
        <StandardMaterial base_color="#7a3e22" perceptual_roughness={0.45} />
      </Mesh3d>
      {[[-0.74, -0.4], [0.74, -0.4], [-0.74, 0.4], [0.74, 0.4]].map(([x, z]) => (
        <Mesh3d key={`${x},${z}`} transform={Transform.fromXyz(x, 0.36, z)}>
          <Cuboid half_size={[0.03, 0.36, 0.03]} />
          <StandardMaterial base_color="#7a3e22" perceptual_roughness={0.55} />
        </Mesh3d>
      ))}
      <Mesh3d transform={Transform.fromXyz(-0.35, 0.925, 0.05)}>
        <Sphere radius={0.16} />
        <StandardMaterial base_color="#ffffff" perceptual_roughness={0.06} metallic={1} />
      </Mesh3d>
      <Mesh3d transform={Transform.fromXyz(0.3, 0.965, -0.1)}>
        <Cylinder radius={0.09} half_height={0.2} />
        <StandardMaterial base_color="#c9b9a3" perceptual_roughness={0.3} />
      </Mesh3d>
    </AbsoluteFill>
  );
}

registerRoot(() => <Composition id="midday" component={Shot} width={1280} height={720} fps={30} durationInFrames={1} />);
```

The panorama lives in the media folder: download it from polyhaven.com (CC0, the 1k `.hdr`).
