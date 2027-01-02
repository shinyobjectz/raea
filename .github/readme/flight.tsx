// raea render flight.tsx flight.mp4 --in rays=on
// raea render flight.tsx parked.png --at 0:00 --in parked=yes,rays=on
import { easeInOut, film, onFrame, ramp, useFactors } from "raea";
import * as T from "three/webgpu";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RectAreaLightTexturesLib } from "three/addons/lights/RectAreaLightTexturesLib.js";

T.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());

const { sin, cos, PI } = Math;
const frames = 96;
const { rays, roll, parked: park } = useFactors();
const parked = park === "yes";
const width = parked ? 960 : 1280,
  height = parked ? 760 : 640;
const paint = (color: string, roughness = 0.35, metalness = 0) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });
const red = paint("#e6171b", 0.215),
  gold = paint("#ffb318", 0.24, 0.1),
  ivory = paint("#fff4d7"),
  ink = paint("#100f21", 0.45),
  rubber = paint("#252136", 0.76),
  steel = paint("#b6c4d7", 0.24, 0.58);
const white = paint("#fffdf7", 0.48);
const ball = new T.SphereGeometry(1, 48, 32);

function place<O extends T.Object3D>(parent: T.Group, item: O, x = 0, y = 0, z = 0) {
  item.position.set(x, y, z);
  parent.add(item);
  return item;
}
function oval(
  parent: T.Group,
  material: T.Material,
  x: number,
  y: number,
  z: number,
  a: number,
  b: number,
  c: number,
) {
  const o = place(parent, new T.Mesh(ball, material), x, y, z);
  o.scale.set(a, b, c);
  return o;
}
function bar(
  parent: T.Group,
  material: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0.04,
) {
  return place(parent, new T.Mesh(new RoundedBoxGeometry(w, h, d, 4, r), material), x, y, z);
}

// Pip's head from Channel Surf. Blend the two ears into the cheeks, keeping the notches on the left.
function headShape() {
  const n = 80,
    field = new MarchingCubes(n, ink, false, false, 65000);
  field.isolation = 0;
  const blend = (a: number, b: number, k: number) =>
    Math.min(a, b) - Math.max(k - Math.abs(a - b), 0) ** 2 / (4 * k);
  for (let iz = 0, i = 0; iz < n; iz++)
    for (let iy = 0; iy < n; iy++)
      for (let ix = 0; ix < n; ix++, i++) {
        const x = (2 * ix) / n - 1,
          y = (2 * iy) / n - 0.76,
          z = (2 * iz) / n - 1;
        let d = Math.hypot(Math.max(0, Math.abs(x) - 0.216), y, z * 0.919) - 0.481;
        if (y > 0.12) {
          const outer = x < 0 ? 0.546 - 0.056 * y : 0.589 + 0.204 * y;
          const inner = x < 0 ? -0.338 + 0.796 * y : -0.462 + 1.36 * y;
          const cut =
            x < 0
              ? 0.09 * Math.exp(-(((y - 0.62) / 0.035) ** 2)) +
                0.06 * Math.exp(-(((y - 0.51) / 0.03) ** 2))
              : 0;
          const a = Math.max(Math.abs(x) - outer + cut, inner - Math.abs(x)) + 0.055;
          const b = Math.abs(z + 0.036 + 0.079 * y) - 0.24 + 0.18 * y + 0.055;
          const edge =
            Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(0, a), Math.max(0, b)) - 0.055;
          d = blend(d, -blend(-edge, (x < 0 ? 0.96 : 0.725) - y, 0.118), 0.069);
        }
        field.field[i] = -d;
      }
  field.update();
  // MarchingCubes preallocates its index buffer. Expand only the active triangles.
  const { index, drawRange } = field.geometry;
  if (index) {
    const active = index.array.subarray(drawRange.start, drawRange.start + drawRange.count);
    field.geometry.setIndex(new T.BufferAttribute(active, 1));
  }
  const geometry = field.geometry.toNonIndexed();
  field.geometry.dispose();
  geometry.normalizeNormals();
  return geometry.translate(0, 0.24, 0);
}

function pilot(plane: T.Group) {
  const head = place(plane, new T.Group(), -0.38, 1.176);
  head.scale.setScalar(1.13);
  place(head, new T.Mesh(headShape(), ink));
  const leather = paint("#693229", 0.54),
    lens = paint("#17769c", 0.13, 0.25);
  const strap = place(
    head,
    new T.Mesh(new T.TorusGeometry(0.51, 0.05, 10, 60), leather),
    0,
    0.292,
    0,
  );
  strap.rotation.x = PI / 2;
  strap.scale.set(1.17, 0.79, 1.1);
  bar(head, gold, 0, 0.407, 0.355, 0.22, 0.052, 0.065);
  const arc = new T.QuadraticBezierCurve3(
    new T.Vector3(-0.164, -0.012, 0),
    new T.Vector3(0, 0.122, 0.085),
    new T.Vector3(0.164, -0.012, 0.012),
  );
  const wink = place(
    head,
    new T.Mesh(new T.TubeGeometry(arc, 24, 0.022, 10), white),
    -0.322,
    -0.037,
    0.507,
  );
  wink.rotation.y = -0.3;
  const eyes = [-1, 1].map((side) => {
    // Flying goggles pushed up above the eyes.
    const rim = place(head, new T.Group(), side * 0.21, 0.402, 0.337);
    rim.rotation.set(-0.42, 0.18 * side, 0);
    oval(rim, leather, 0, 0, 0, 0.205, 0.179, 0.105);
    oval(rim, gold, 0, 0, 0.049, 0.187, 0.16, 0.093);
    oval(rim, lens, 0, 0, 0.085, 0.151, 0.127, 0.079);

    const eye = place(head, new T.Group(), side * 0.322, -0.012, 0.444);
    eye.rotation.y = side * 0.29;
    oval(eye, white, 0, 0, 0, 0.242, 0.28, 0.109);
    const pupil = place(eye, new T.Group(), -side * 0.032, 0, 0.094);
    oval(pupil, ink, 0, 0, 0, 0.105, 0.156, 0.048);
    oval(pupil, white, -0.032, 0.073, 0.04, 0.024, 0.024, 0.014);
    for (const j of [0, 1]) {
      oval(
        head,
        ink,
        side * (0.78 + j * 0.013),
        -0.145 - 0.124 * j,
        0.126,
        0.106,
        0.03,
        0.032,
      ).rotation.z = side * (0.27 - j * 0.88);
    }
    return { eye, pupil, side };
  });
  oval(plane, gold, -0.4, 0.702, 0, 0.61, 0.155, 0.55);
  oval(plane, gold, -0.78, 0.812, 0.29, 0.184, 0.156, 0.178);
  // A knitted scarf. Keep the end at Pip's neck fixed while the wave runs down it.
  const silk = new T.PlaneGeometry(1, 1, 50, 6);
  const uv = silk.getAttribute("uv"),
    cloth = silk.getAttribute("position");
  const weave = gold.clone();
  weave.side = T.DoubleSide;
  place(plane, new T.Mesh(silk, weave), -0.77, 0.8, 0.265);
  return (t: number, wide: number) => {
    const turn = (1 - cos(t)) / 2;
    head.rotation.set(
      0.04 * sin(2 * t) - 0.06,
      1.08 - 0.37 * turn + 1.46 * wide ** 3,
      0.09 * sin(t + 0.4) - 0.04,
    );
    const close = Math.exp(-(((t - 1.1) / 0.228) ** 4));
    wink.visible = close > 0.75;
    for (const { eye, pupil, side } of eyes) {
      eye.visible = side > 0 || !wink.visible;
      eye.scale.y = 1 - (side < 0 ? 0.98 : 0.12) * close;
      pupil.position.x = -side * 0.035 + 0.045 * (1 - turn);
    }
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i) - 0.5,
        wave = 3 * t - 6 * u;
      cloth.setXYZ(
        i,
        -2.09 * u + 0.12 * (1 - 2 * Math.abs(v)) * u ** 12,
        u * (0.96 + 0.122 * sin(wave)) + 0.214 * v,
        0.15 * u * cos(wave) + 0.04 * v * v,
      );
    }
    cloth.needsUpdate = true;
    silk.computeVertexNormals();
  };
}

// Turn the fuselage profile around the nose-to-tail axis.
function planeModel(plane: T.Group) {
  const turn = (material: T.Material, profile: number[][], start = 0, arc = 2 * PI) => {
    const g = new T.LatheGeometry(
      profile.map(([x, r]) => new T.Vector2(r, x)),
      80,
      start,
      arc,
    );
    place(plane, new T.Mesh(g, material)).rotation.z = -PI / 2;
  };
  const body = [
    [-2.97, 0],
    [-2.9, 0.106],
    [-2.5, 0.186],
    [-1.9, 0.272],
    [-1, 0.46],
    [-0.4, 0.562],
    [0.4, 0.662],
    [0.92, 0.692],
    [1.25, 0.68],
  ];
  turn(red, body);
  // The cream racing stripe follows the taper of the body.
  const stripe = body.slice(1).map(([x, r]) => [x, r + 0.004]);
  for (const angle of [0, PI]) turn(ivory, stripe, angle - 0.34, 0.28);
  const badge = place(plane, new T.Group(), -0.24, 0.117, 0.577);
  badge.rotation.set(-0.21, -0.13, 0);
  oval(badge, red, 0, 0, 0, 0.337, 0.337, 0.032);
  oval(badge, ivory, 0, 0, 0.01, 0.3, 0.3, 0.044);
  const star = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * PI) / 5,
      r = i % 2 ? 0.11 : 0.239;
    if (i === 0) star.moveTo(0, r);
    else star.lineTo(r * sin(a), r * cos(a));
  }
  place(
    badge,
    new T.Mesh(
      new T.ExtrudeGeometry(star, { depth: 0.016, bevelEnabled: false }),
      paint("#153575"),
    ),
    0,
    0,
    0.046,
  );
  turn(ink, [
    [1.21, 0.675],
    [1.4, 0.68],
    [1.41, 0],
  ]);
  turn(gold, [
    [1.19, 0.68],
    [1.25, 0.688],
    [1.33, 0.688],
  ]);
  turn(red, [
    [1.32, 0.685],
    [1.36, 0.696],
    [1.76, 0.696],
    [1.84, 0.68],
    [1.92, 0.62],
    [1.952, 0.54],
    [1.946, 0.5],
    [1.8, 0.49],
  ]);
  turn(ink, [
    [1.866, 0.51],
    [1.87, 0],
  ]);
  for (let j = 0; j < 12; j++) {
    const a = (j * PI) / 6;
    bar(plane, rubber, 1.912, 0.348 * sin(a), 0.348 * cos(a), 0.096, 0.29, 0.108).rotation.x =
      a - PI / 2;
    oval(plane, steel, 1.435, 0.693 * sin(a), 0.693 * cos(a), 0.03, 0.03, 0.03);
  }
  oval(plane, paint("#782938"), -0.34, 0.518, 0, 0.846, 0.12, 0.568);
  oval(plane, ink, -0.34, 0.55, 0, 0.81, 0.107, 0.514);
  for (const z of [-0.36, 0.36]) oval(plane, ink, 0.175, 0.607, z, 0.15, 0.127, 0.134);
  oval(plane, red, -2.382, 0.45, 0, 0.471, 0.68, 0.087).rotation.z = 0.42;
  oval(plane, ivory, -2.438, 0.62, 0, 0.213, 0.213, 0.136);
  oval(plane, red, -2.438, 0.62, 0, 0.114, 0.114, 0.154);
  oval(plane, red, -2.422, 0, 0, 0.614, 0.085, 1.17);
  // Tail wheel and two underwing wheels.
  bar(plane, ink, -2.42, -0.585, 0, 0.089, 1, 0.089).rotation.z = -0.3;
  oval(plane, rubber, -2.57, -1.05, 0, 0.16, 0.16, 0.1);
  oval(plane, gold, -2.57, -1.05, 0, 0.067, 0.067, 0.116);
  for (const s of [-1, 1]) {
    const wing = place(plane, new T.Group(), 0.425, -0.274, s * 0.23);
    wing.rotation.x = s * (PI / 2 - 0.085);
    wing.scale.z = 0.158;
    const band = (material: T.Material, ...profile: number[][]) => {
      const section = new T.LatheGeometry(
        profile.map(([z, r]) => new T.Vector2(r, z)),
        48,
      );
      place(wing, new T.Mesh(section, material));
    };
    band(red, [0, 0.79], [2.25, 0.63]);
    band(ivory, [2.25, 0.63], [2.53, 0.61]);
    band(red, [2.53, 0.61], [2.66, 0.6]);
    band(ivory, [2.66, 0.6], [2.78, 0.59]);
    band(
      red,
      [2.78, 0.59],
      [3, 0.575],
      [3.15, 0.55],
      [3.28, 0.48],
      [3.39, 0.34],
      [3.45, 0.18],
      [3.47, 0],
    );
    bar(plane, steel, 0.738, -0.668, 0.674 * s, 0.14, 0.88, 0.107).rotation.x = -s * 0.45;
    const wheel = place(plane, new T.Group(), 0.76, -0.892, s * 0.865);
    place(wheel, new T.Mesh(new T.TorusGeometry(0.214, 0.104, 16, 56), rubber));
    oval(wheel, red, 0, 0, 0, 0.195, 0.195, 0.092);
    oval(wheel, gold, 0, 0, 0, 0.082, 0.082, 0.12);
  }
  const prop = place(plane, new T.Group(), 2.077);
  for (const s of [-1, 1]) {
    oval(prop, ink, 0, 0.634 * s, 0, 0.074, 0.57, 0.153).rotation.y = 0.21;
    oval(prop, gold, 0, 1.108 * s, 0, 0.06, 0.113, 0.093);
  }
  oval(prop, gold, 0.116, 0, 0, 0.324, 0.278, 0.278);
  return prop;
}

function Flight() {
  const camera = new T.PerspectiveCamera(23, width / height, 0.1, 80);
  const world = new T.Group(),
    plane = place(world, new T.Group());
  const propeller = planeModel(plane),
    pip = pilot(plane);
  const sky = place(world, new T.HemisphereLight("#e3f7ff", "#b4ccff", 1.73), 0, 1, 0);
  const key = place(world, new T.RectAreaLight("#fff2dd", 7.7, 5, 4), -2, 6, 4);
  key.lookAt(0, 0, 0);
  const rim = place(world, new T.RectAreaLight("#ffdfb9", 11, 4, 3), 4, 5, -2);
  rim.lookAt(0, 0, 0);
  // Several depths of cloud slide past the camera. Each returns offscreen.
  const cloud = paint("#d8e6f7", 0.96);
  cloud.emissive.set("#8291a6");
  const clouds = parked
    ? []
    : [
        [-5.1, 1.4, -5, 0.65],
        [4.86, 1.48, -5, 0.42],
        [-2.97, 2.75, -7, 0.23],
        [-11.2, 1.55, -6, 0.65],
        [12.6, 2.16, -6, 0.56],
        [8.48, 2.6, -7, 0.29],
        [7.1, -1.36, -7, 1.44],
        [-6.81, -1.4, -7, 1.26],
        ...Array.from({ length: 10 }, (_, i) => [-16 + i * 3.2, -6.53, -6, 2.03]),
        ...Array.from({ length: 16 }, (_, i) => [
          -16 + i * 2,
          -4.25 + sin(i * 3.7) * 0.54,
          -6,
          1.7 + 0.54 * cos(i),
        ]),
        [-13, -2.98, -1, 1.46],
        [13.42, -3.1, -1, 1.6],
        [19, -2.9, -1, 1.69],
        [-5.7, -2.54, -1, 1.46],
        [2, -3.1, 0, 0.87],
        [4.71, -2.35, 0, 1.39],
        [-3.78, -2.8, 2, 1],
        [4.26, -2.85, 2, 1.04],
        [-18.5, -3.1, 2, 1.26],
        [17, -3.0, 2, 1.36],
      ].map(([x, y, z, size], i) => {
        const puff = place(world, new T.Group(), x, y, z);
        puff.scale.setScalar(size);
        puff.rotation.y = i % 2 ? 0 : PI;
        const knots = [
          [-1.34, -0.21, 0.29],
          [-0.82, -0.1, 0.47],
          [-0.21, 0.23, 0.82],
          [0.54, 0.04, 0.61],
          [1.14, -0.15, 0.37],
          [0.29, -0.21, 0.5],
        ];
        for (const [a, b, r] of knots)
          oval(puff, cloud, a, b + r * 0.2 * sin(4 * i + a), 0, r * 1.12, r, r);
        return { puff, x, y, loop: z > 0 ? 54 : z > -4 ? 40 : 32 };
      });
  if (parked) {
    camera.position.set(0, 1.85, 13.9);
    camera.lookAt(0, -0.14, 0);
    sky.intensity = 1.32;
    bar(world, paint("#5596bb", 0.03, 0.63), 0, -1.31, 0, 60, 0.2, 60);
    bar(world, paint("#5996b0", 0.7), 0, 2, -6, 60, 12, 0.2);
  }
  onFrame((frame) => {
    const t = (2 * PI * frame) / frames;
    const progress = roll === "off" ? 0 : ramp(frame, 14, 82);
    const wide = sin(PI * progress) ** 2;
    pip(t, wide);
    propeller.rotation.x = 0.34 + 7 * t;
    if (parked) plane.rotation.set(0, -0.77, 0);
    else {
      // Pull back far enough for both wingtips as Pip rolls.
      camera.position.set(0, 2.3, 12.8 + 10 * wide);
      camera.lookAt(0, 0.32 * (1 - wide), 0);
      plane.position.y = 0.14 * sin(t) + 0.09 * wide;
      plane.rotation.set(
        0.106 + 0.18 * sin(t + 0.5),
        -0.71 + 0.125 * sin(t),
        0.105 * cos(t),
        "YZX",
      );
      plane.rotateX(-2 * PI * easeInOut(progress));
      for (const { puff, x, y, loop } of clouds) {
        const drift = x - (loop * frame) / frames;
        puff.position.x = drift < -loop / 2 ? drift + loop : drift;
        if (puff.position.z >= -1) puff.position.y = y - 2.6 * wide;
      }
    }
  });
  return (
    <>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "linear-gradient(#1461cb, #62caff 50%, #fff6c8)",
        }}
      />
      {camera}
      {world}
    </>
  );
}
export default film({
  width,
  height,
  frames: parked ? 1 : frames,
  fps: 24,
  rays: rays === "on" ? true : undefined,
  view: Flight,
});
