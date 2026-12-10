// The renderer benchmark's built rooms (raea light check, scenes.json here; ~/.claude/plans/renderer-one-path.md R0):
// LightBench's room (tools/bench/lightbench scene 2, docs/lightbench.feature LB6) drawn by raea, two ways.
//   lightbench-room   lit by LightBench's lights: one behind a pillar out of view, whose shadow falls into the frame,
//                     and sixteen on a ring, each a different colour (the many-small-lights case)
//   sunroom           no lamps: the sun through the 3 x 1.6 m window in the left wall, the room lit by its bounce (the
//                     sunlit interior)
// The room is 8 x 3.6 x 11 m inside; a (2, 3) torus knot stands in it, a wall occluding part of it.
import { Composition, registerRoot } from "raea";
import { Camera3d } from "raea/camera";
import { DirectionalLight, PointLight } from "raea/light";
import { Mesh3d } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { Transform } from "raea/transform";
import { ToneMapping, manifold } from "raea/3d";

type V3 = [number, number, number];

/** the shell: walls, ceiling and floor (LightBench's scene.rs), the window the gap in the left wall */
const SHELL: [V3, V3][] = [
  [[0, 1.9, -3.1], [8.4, 3.8, 0.2]],
  [[0, 1.9, 8.1], [8.4, 3.8, 0.2]],
  [[4.1, 1.9, 2.5], [0.2, 3.8, 11.4]],
  [[-4.1, 0.45, 2.5], [0.2, 0.9, 11.4]],
  [[-4.1, 3.15, 2.5], [0.2, 1.3, 11.4]],
  [[-4.1, 1.7, -1.85], [0.2, 1.6, 2.7]],
  [[-4.1, 1.7, 5.35], [0.2, 1.6, 5.7]],
  [[0, 3.7, 2.5], [8.4, 0.2, 11.4]],
];

/** LightBench's (2, 3) torus knot, its tube 0.33 thick, at half scale: a circle extruded into a long tube and bent
 *  along the curve (the frame from the curve's first and second differences, as knot_data takes it) */
function knot() {
  const seg = 256, ring = 24, r = 0.33;
  const circle: [number, number][] = Array.from({ length: ring }, (_, j) => [r * Math.cos((2 * Math.PI * j) / ring), r * Math.sin((2 * Math.PI * j) / ring)]);
  const c = (t: number): V3 => [(2 + Math.cos(3 * t)) * Math.cos(2 * t), (2 + Math.cos(3 * t)) * Math.sin(2 * t), -Math.sin(3 * t)];
  const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  return manifold.extrude([circle], 1, { divisions: seg }).warp((x, y, z) => {
    const t = z * 2 * Math.PI, e = 1e-3;
    const [c0, cp, cm] = [c(t), c(t + e), c(t - e)];
    const d1 = sub(cp, cm), d2 = sub(sub(cp, c0), sub(c0, cm));
    const tan = unit(d1), b = unit(cross(d1, d2)), n = cross(b, tan);
    return [0.5 * (c0[0] + n[0] * x + b[0] * y), 1.75 + 0.5 * (c0[1] + n[1] * x + b[1] * y), 0.5 * (c0[2] + n[2] * x + b[2] * y)];
  });
}

const KNOT = knot();
const PILLAR: V3 = [4.6, 2, 3];

/** a hue, saturation and lightness as hex (the 3D renderer takes hex colours) */
function hsl(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return "#" + [0, 8, 4].map((n) => Math.round(f(n) * 255).toString(16).padStart(2, "0")).join("");
}

/** LightBench's ring at time 0: sixteen lights round the knot, each its own colour, heights varied */
const RING = Array.from({ length: 16 }, (_, i) => {
  const f = i / 16, a = f * 2 * Math.PI;
  return { at: [3.6 * Math.cos(a), 1.3 + 1.6 * (0.5 + 0.5 * Math.sin(f * 17)), 3.6 * Math.sin(a)] as V3, color: hsl(f * 360, 0.7, 0.6) };
});

function Room({ lamps }: { lamps: boolean }) {
  return (
    <>
      <Camera3d transform={Transform.fromXyz(0, 2.2, 7).lookingAt([0, 1.3, 0])} projection={{ Perspective: { fov: 1.0, near: 0.05, far: 200 } }} />
      <ToneMapping mode="agx" exposure={lamps ? 0 : -1} />
      {SHELL.map(([at, size], k) => (
        <Mesh3d key={k} name={`shell-${k}`} shape={manifold.box(...size)} transform={Transform.fromXyz(...at)}>
          <StandardMaterial base_color="#d1ccc2" perceptual_roughness={0.6} />
        </Mesh3d>
      ))}
      <Mesh3d name="floor" shape={manifold.box(8, 0.02, 11)} transform={Transform.fromXyz(0, 0.01, 2.5)}><StandardMaterial base_color="#8c6b4d" perceptual_roughness={0.6} /></Mesh3d>
      <Mesh3d name="ground" shape={manifold.box(160, 0.02, 160)} transform={Transform.fromXyz(0, -0.02, 0)}><StandardMaterial base_color="#9e9e99" perceptual_roughness={0.6} /></Mesh3d>
      <Mesh3d name="knot" shape={KNOT}><StandardMaterial base_color="#d96b2e" perceptual_roughness={0.6} /></Mesh3d>
      <Mesh3d name="wall" shape={manifold.box(0.2, 2.5, 3)} transform={Transform.fromXyz(-2.5, 1.25, 0)}><StandardMaterial base_color="#596b8c" perceptual_roughness={0.6} /></Mesh3d>
      <Mesh3d name="pillar" shape={manifold.box(0.4, 4, 0.4)} transform={Transform.fromXyz(...PILLAR)}><StandardMaterial base_color="#e6e6e0" perceptual_roughness={0.6} /></Mesh3d>
      {lamps ? (
        <>
          <PointLight transform={Transform.fromXyz(6.2, 2.4, 4.4)} intensity={60000} range={14} radius={0.05} color="#fff6ea" shadow_maps_enabled />
          {RING.map((l, i) => (
            <PointLight key={i} transform={Transform.fromXyz(...l.at)} intensity={12000} range={9} radius={0.05} color={l.color} shadow_maps_enabled />
          ))}
        </>
      ) : (
        <DirectionalLight transform={Transform.fromXyz(-20, 12, 4).lookingAt([-4.1, 1.7, 1])} illuminance={60000} shadow_maps_enabled />
      )}
    </>
  );
}

registerRoot(() => (
  <>
    <Composition id="lightbench-room" component={() => <Room lamps />} width={1280} height={720} fps={30} durationInFrames={30} />
    <Composition id="sunroom" component={() => <Room lamps={false} />} width={1280} height={720} fps={30} durationInFrames={30} />
  </>
));
