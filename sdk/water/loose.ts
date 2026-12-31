// Water that comes loose: it falls, splashes, is poured, and pushes what floats in it as that pushes back. It's a film's own,
// so it comes out the same each time, from any frame of it. What it's worked out with is in loose.wgsl.ts.
import * as THREE from "three/webgpu";
import * as code from "./loose.wgsl";

export type Place = [x: number, y: number, z: number];
/** Something solid in it that isn't one of the world's bodies. A `cup` is open at the top. Sizes are from the middle out. */
export type Solid = { at: Place; turn?: [x: number, y: number, z: number, w: number] } & (
  | { ball: number }
  | { box: Place }
  | { capsule: [radius: number, half: number] }
  | { cylinder: [radius: number, half: number] }
  | { cup: [radius: number, half: number, wall: number] }
);
export type Pour = { from: Place; going: Place; wide: number };
export type Loose = {
  /** the corners of where it can be, in metres. Its floor is the bottom of that. */
  from: Place;
  to: Place;
  /** how many cells along its longest side: more is finer, and slower */
  fine?: number;
  /** what's there at the start, as boxes from corner to corner */
  full?: { from: Place; to: Place; going?: Place }[];
  /** whether its sides are walls, or it can run off them */
  walls?: boolean;
  /** 0 is water; 0.0001 is oil, 0.001 paint, 0.005 honey: square metres a second */
  thick?: number;
  /** kilos in a cubic metre */
  density?: number;
  /** the most of it there can be, where it's poured: cubic metres */
  most?: number;
  gravity?: Place;
  /** a Rapier world, whose bodies are in it */
  world?: any;
  /** what holds it or stands in it: those that move are given as they are at a frame, always as many of them */
  solids?: Solid[] | ((frame: number) => Solid[]);
};
const EACH = 8,
  DOTS = 192,
  SWEEPS = 14;

/** Dots spread evenly on a solid's skin, each with the share of it that's its own and which way is out. */
export function skin(kind: number, [a, b, c]: number[]): number[][] {
  const out: number[][] = [];
  if (kind === 1) {
    const all = 8 * (a * b + b * c + a * c);
    for (const [k, u, v, d] of [
      [0, b, c, a],
      [1, a, c, b],
      [2, a, b, c],
    ] as number[][]) {
      const n = Math.max(2, Math.round(Math.sqrt((DOTS * u * 4 * v) / all / (v / u)))),
        m = Math.max(2, Math.round((n * v) / u));
      for (const side of [-1, 1])
        for (let i = 0; i < n; i++)
          for (let j = 0; j < m; j++) {
            const x = ((i + 0.5) / n) * 2 * u - u,
              y = ((j + 0.5) / m) * 2 * v - v,
              p = [0, 0, 0],
              o = [0, 0, 0],
              [e, f] = [0, 1, 2].filter((q) => q !== k);
            [p[k], p[e], p[f]] = [side * d, x, y];
            o[k] = side;
            out.push([...p, (4 * u * v) / (n * m), ...o]);
          }
    }
    return out;
  }
  // anything round, by the golden angle
  const turn = Math.PI * (3 - Math.sqrt(5)),
    body = kind === 0 ? 0 : 2 * Math.PI * a * 2 * b,
    caps = kind === 3 ? 2 * Math.PI * a * a : 4 * Math.PI * a * a,
    n = Math.round((DOTS * body) / (body + caps)),
    m = DOTS - n;
  for (let i = 0; i < n; i++) {
    const [x, z] = [Math.cos(turn * i), Math.sin(turn * i)];
    out.push([x * a, ((i + 0.5) / n) * 2 * b - b, z * a, body / n, x, 0, z]);
  }
  for (let i = 0; i < m; i++) {
    if (kind === 3) {
      const side = i % 2 ? 1 : -1,
        r = a * Math.sqrt((i + 0.5) / m);
      out.push([r * Math.cos(turn * i), side * b, r * Math.sin(turn * i), caps / m, 0, side, 0]);
      continue;
    }
    const y = 1 - (2 * (i + 0.5)) / m,
      r = Math.sqrt(1 - y * y),
      [x, z] = [r * Math.cos(turn * i), r * Math.sin(turn * i)];
    out.push([x * a, y * a + (kind === 2 ? Math.sign(y) * b : 0), z * a, caps / m, x, y, z]);
  }
  return out;
}
export const room = (kind: number, [a, b, c]: number[]) =>
  kind === 0
    ? (4 / 3) * Math.PI * a ** 3
    : kind === 1
      ? 8 * a * b * c
      : Math.PI * a * a * 2 * b + (kind === 2 ? (4 / 3) * Math.PI * a ** 3 : 0);
const given = (s: Solid): [number, number[]] =>
  "ball" in s
    ? [0, [s.ball, 0, 0]]
    : "box" in s
      ? [1, s.box]
      : "capsule" in s
        ? [2, [...s.capsule, 0]]
        : "cylinder" in s
          ? [3, [...s.cylinder, 0]]
          : [4, s.cup];
/** A collider as one of those, by the numbers Rapier has for its shapes. */
export function shapeOf(c: any): [number, number[]] {
  const s = c.shape,
    { type } = s;
  if (type === 0) return [0, [s.radius, 0, 0]];
  if (type === 1 || type === 12) return [1, [s.halfExtents.x, s.halfExtents.y, s.halfExtents.z]];
  if (type === 2) return [2, [s.radius, s.halfHeight, 0]];
  if (type === 10 || type === 14) return [3, [s.radius, s.halfHeight, 0]];
  throw new Error(
    "water knows balls, boxes, capsules and cylinders: give the body colliders of those, several if its shape needs them",
  );
}

export function loose(o: Loose) {
  const { from, to, fine = 64, walls = true, density = 1000, thick = 0 } = o,
    long = to.map((v, k) => v - from[k]),
    h = Math.max(...long) / fine,
    n = long.map((l) => Math.max(2, Math.round(l / h)) + 2),
    cells = n[0] * n[1] * n[2],
    s = h / 2;
  if (long.some((l) => !(l > 0)))
    throw new Error("water's `to` has to be past its `from` each way");
  if (cells > 3_000_000)
    throw new Error(`water ${n.join(" by ")} cells is too much: make fine smaller`);
  // what's there to begin with, eight to a cell, each a little off its place so none line up
  const start: number[] = [],
    going: number[] = [];
  let seed = 1;
  const chance = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32 - 0.5;
  };
  for (const f of o.full ?? [])
    for (let z = f.from[2] + s / 2; z < f.to[2]; z += s)
      for (let y = f.from[1] + s / 2; y < f.to[1]; y += s)
        for (let x = f.from[0] + s / 2; x < f.to[0]; x += s) {
          start.push(x + chance() * s * 0.5, y + chance() * s * 0.5, z + chance() * s * 0.5, 1);
          going.push(...(f.going ?? [0, 0, 0]), 0);
        }
  const there = start.length / 4,
    count = Math.max(1, there, Math.ceil((o.most ?? 0) / s ** 3));
  if (count > 2_000_000) throw new Error(`${count} drops is too much: make fine smaller`);
  const attribute = (fill: number[], size = 4) => {
    const a = new Float32Array(count * size);
    a.set(fill);
    return new THREE.StorageBufferAttribute(a, size);
  };
  const place = attribute(start),
    speed = attribute(going),
    wide = attribute([]),
    turn = attribute([]),
    foam = attribute([], 1);
  for (let i = 0; i < count; i++) {
    wide.setXYZW(i, 1, 1, 1, 1);
    turn.setW(i, 1);
    if (i >= there) place.setXYZW(i, 0, -1e5, 0, 0);
  }

  // the world's bodies, and the solids that aren't its own
  const G =
    o.gravity ??
    (o.world
      ? ([o.world.gravity.x, o.world.gravity.y, o.world.gravity.z] as Place)
      : [0, -9.81, 0]);
  let bodies: any[] = [],
    /** each body's size, its skin's, and how far that is from its middle */
    own: { volume: number; area: number; reach: number }[] = [],
    known: string | undefined,
    shapes = new ArrayBuffer(48),
    dots = new Float32Array(8),
    shapeCount = 0,
    dotCount = 0;
  const solids = (frame: number) =>
    typeof o.solids === "function" ? o.solids(frame) : (o.solids ?? []);
  let were = solids(0);
  const look = () => {
    const now: any[] = [];
    o.world?.bodies.forEach((b: any) => {
      if (b.numColliders() && b.isEnabled()) now.push(b);
    });
    const as = `${now.map((b) => b.handle)}`;
    if (as === known) return false;
    known = as;
    bodies = now;
    const all: { at: number[]; turn: number[]; size: number[]; kind: number; body: number }[] = [],
      spots: number[] = [];
    were.forEach((g, i) => {
      const [kind, size] = given(g),
        // a cup's wall is as thick as the water can tell, on its outside
        more = kind === 4 ? Math.max(0, 1.6 * h - size[2]) : 0;
      all.push({
        at: [0, -more / 2, 0],
        turn: [0, 0, 0, 1],
        size: kind === 4 ? [size[0] + more, size[1] + more / 2, size[2] + more] : size,
        kind,
        body: now.length + i,
      });
    });
    own = bodies.map(() => ({ volume: 0, area: 0, reach: 0 }));
    bodies.forEach((b, i) => {
      for (let c = 0; c < b.numColliders(); c++) {
        const it = b.collider(c);
        if (it.isSensor()) continue;
        const [kind, size] = shapeOf(it),
          p = it.translationWrtParent() ?? { x: 0, y: 0, z: 0 },
          q = it.rotationWrtParent() ?? { x: 0, y: 0, z: 0, w: 1 },
          r = new THREE.Quaternion(q.x, q.y, q.z, q.w);
        own[i].volume += room(kind, size);
        all.push({ at: [p.x, p.y, p.z], turn: [q.x, q.y, q.z, q.w], size, kind, body: i });
        if (b.isDynamic())
          for (const [x, y, z, area, u, v, w] of skin(kind, size)) {
            const at = new THREE.Vector3(x, y, z).applyQuaternion(r).add(p as THREE.Vector3),
              out = new THREE.Vector3(u, v, w).applyQuaternion(r);
            spots.push(at.x, at.y, at.z, area, out.x, out.y, out.z, i);
            own[i].area += area;
            own[i].reach = Math.max(own[i].reach, at.length());
          }
      }
    });
    shapeCount = all.length;
    dotCount = spots.length / 8;
    shapes = new ArrayBuffer(48 * Math.max(1, all.length));
    dots = new Float32Array(Math.max(8, spots.length));
    dots.set(spots);
    const f = new Float32Array(shapes),
      i32 = new Int32Array(shapes);
    all.forEach((a, i) => {
      f.set(a.at, i * 12);
      i32[i * 12 + 3] = a.body;
      f.set(a.turn, i * 12 + 4);
      f.set(a.size, i * 12 + 8);
      i32[i * 12 + 11] = a.kind;
    });
    return true;
  };

  // each shape, then where each block of cells' list of what's near it starts, and then the lists
  const blocks = n.map((v) => Math.ceil(v / code.BLOCK)),
    many = blocks[0] * blocks[1] * blocks[2];
  let list = new Uint32Array(0);
  /** Sorts them into blocks by where they are now and will be a frame on. Whether there's more to say than there was room for. */
  const sort = (f: Float32Array, dt: number) => {
    const near: number[][] = Array.from({ length: many }, () => []),
      s = new Float32Array(shapes),
      whole = new Int32Array(shapes),
      q = new THREE.Quaternion(),
      its = new THREE.Quaternion(),
      at = new THREE.Vector3(),
      m = new THREE.Matrix4();
    let all = 0;
    for (let i = 0; i < shapeCount; i++) {
      const k = i * 12,
        b = whole[k + 3] * 32,
        kind = whole[k + 11],
        [r, half] = s.subarray(k + 8),
        size =
          kind === 1
            ? s.subarray(k + 8, k + 11)
            : [r, kind === 0 ? r : kind === 2 ? half + r : half, r];
      q.fromArray(f, b + 4);
      at.fromArray(s, k).applyQuaternion(q);
      const reach = at.length() + Math.hypot(...size),
        turn = Math.hypot(f[b + 12], f[b + 13], f[b + 14]) * dt,
        e = m.makeRotationFromQuaternion(q.multiply(its.fromArray(s, k + 4))).elements,
        [lo, hi] = [-1, 1].map((side) =>
          [0, 1, 2].map((a) => {
            const wide = [0, 1, 2].reduce((w, j) => w + Math.abs(e[j * 4 + a]) * size[j], 0),
              goes = f[b + 8 + a] * dt,
              edge =
                f[b + a] +
                at.getComponent(a) +
                side *
                  (wide +
                    2 * h +
                    turn * reach +
                    Math.hypot(...G) * dt * dt +
                    Math.max(0, side * goes));
            return Math.floor((edge - from[a] + h) / h / code.BLOCK);
          }),
        );
      for (let z = Math.max(0, lo[2]); z <= Math.min(blocks[2] - 1, hi[2]); z++)
        for (let y = Math.max(0, lo[1]); y <= Math.min(blocks[1] - 1, hi[1]); y++)
          for (let x = Math.max(0, lo[0]); x <= Math.min(blocks[0] - 1, hi[0]); x++) {
            near[x + blocks[0] * (y + blocks[1] * z)].push(i);
            all++;
          }
    }
    const head = shapeCount * 12,
      long = head + many + 1 + all,
      more = long > list.length;
    if (more) list = new Uint32Array(Math.ceil((long * 1.5) / 4) * 4);
    list.set(new Uint32Array(shapes, 0, head));
    let to = head + many + 1;
    near.forEach((l, i) => {
      list[head + i] = to;
      list.set(l, to);
      to += l.length;
    });
    list[head + many] = to;
    return more;
  };

  let device: GPUDevice | undefined,
    made: ReturnType<typeof build> | undefined,
    parts: GPUBuffer[] = [],
    tick = 0,
    owed = 0,
    poured = there;
  function build(renderer: any) {
    device = renderer.backend.device as GPUDevice;
    const d = device,
      buffer = (size: number, usage = 0x80 | 0x4 | 0x8) => {
        const b = d.createBuffer({ size: Math.max(16, size), usage });
        parts.push(b);
        return b;
      },
      of = (a: THREE.StorageBufferAttribute): GPUBuffer => {
        renderer.backend.createStorageAttribute(a);
        return renderer.backend.get(a).buffer;
      },
      p = of(place),
      v = of(speed),
      sums = buffer(cells * 28),
      [flow, before, open, wall] = [0, 0, 0, 0].map(() => buffer(cells * 16)),
      asks = buffer(cells * 8),
      push = buffer(cells * 4),
      many = buffer(cells * 32),
      looks = buffer(count * 32),
      body = buffer(128 * Math.max(1, bodies.length + were.length)),
      shape = buffer(4 * list.length),
      spots = buffer(dots.byteLength),
      felt = buffer(32 * Math.max(1, bodies.length + were.length)),
      back = buffer(128 * Math.max(1, bodies.length + were.length), 0x1 | 0x8),
      nows = buffer(256 * 64, 0x40 | 0x8);
    d.queue.writeBuffer(spots, 0, dots);
    const step = (
      name: string,
      wgsl: string,
      with_: GPUBuffer[],
      constants?: Record<string, number>,
    ) => {
      const module = d.createShaderModule({ code: wgsl, label: name }),
        writes = [
          ...wgsl.matchAll(/@binding\((\d+)\) var<(uniform|storage, read_write|storage, read)>/g),
        ],
        layout = d.createBindGroupLayout({
          entries: writes.map(([, i, kind]) => ({
            binding: +i,
            visibility: 4,
            buffer:
              kind === "uniform"
                ? { type: "uniform" as const, hasDynamicOffset: true, minBindingSize: 144 }
                : {
                    type:
                      kind === "storage, read"
                        ? ("read-only-storage" as const)
                        : ("storage" as const),
                  },
          })),
        });
      return {
        pipe: d.createComputePipeline({
          label: name,
          layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
          compute: { module, entryPoint: "main", constants },
        }),
        group: d.createBindGroup({
          layout,
          entries: [
            { binding: 0, resource: { buffer: nows, size: 144 } },
            ...with_.map((b, i) => ({ binding: i + 1, resource: { buffer: b } })),
          ],
        }),
      };
    };
    return {
      nows,
      body,
      shape,
      back,
      spread: step("spread", code.spread, [p, v, sums]),
      settle: step("settle", code.settle, [sums, flow, before, open, wall, body, shape]),
      drag: [0, 1].map((red) => step("drag", code.drag, [flow, before, open], { red })),
      gather: step("gather", code.gather, [flow, open, wall, asks]),
      press: [0, 1].map((red) => step("press", code.press, [asks, open, push], { red })),
      ease: step("ease", code.ease, [flow, open, push, before]),
      lean: step("lean", code.lean, [flow, push, open, body, spots, felt]),
      carry: step("carry", code.carry, [body, felt]),
      go: step("go", code.go, [p, v, flow, before, open, body, shape, looks]),
      many,
      crowd: step("crowd", code.crowd, [p, many]),
      part: step("part", code.part, [p, many, open]),
      dress: step("dress", code.dress, [v, looks, of(wide), of(turn), of(foam)]),
    };
  }
  /** What's made for the bodies there were is made again, and the water stays as it is. */
  const forget = () => {
    for (const b of parts) b.destroy();
    parts = [];
    made = undefined;
  };
  // no step is so long that water crosses more than a few cells in it
  const tall = Math.max(long[1], 0.01),
    thrown = Math.max(0, ...(o.full ?? []).map((f) => Math.hypot(...(f.going ?? [])))),
    quickest = Math.sqrt(2 * Math.hypot(...G) * tall) || 1,
    most = Math.min(1 / 120, (2.5 * h) / quickest);

  return {
    place,
    speed,
    foam,
    /** how it's drawn: `ellipsoids` as three-waterworks takes them */
    shape: { centers: place, radii: wide, rotations: turn },
    spacing: s,
    count,
    get poured() {
      return poured;
    },
    /** One frame of it. Bodies are given what the water does to them, for the world's own next step. */
    async step(renderer: any, dt: number, pour?: Pour, frame = 0) {
      if (look() && made) {
        // others have come or gone
        forget();
      }
      const are = solids(frame);
      if (are.length !== were.length)
        throw new Error("water's solids have to be as many at every frame");
      const ticks = Math.max(1, Math.ceil(dt / most - 1e-9)),
        each = dt / ticks,
        nb = bodies.length + were.length;
      let swept = 0;
      if (nb) {
        const f = new Float32Array(32 * nb);
        are.forEach((g, i) => {
          const a = were[i],
            k = (bodies.length + i) * 32,
            q = new THREE.Quaternion(...(a.turn ?? [0, 0, 0, 1])).normalize(),
            // the turn from how it was to how it is, the short way
            by = new THREE.Quaternion(...(g.turn ?? [0, 0, 0, 1]))
              .normalize()
              .multiply(q.clone().invert());
          if (by.w < 0) by.set(-by.x, -by.y, -by.z, -by.w);
          const v = g.at.map((x, k) => (x - a.at[k]) / dt),
            w = [by.x, by.y, by.z].map((x) => (2 * x) / dt);
          swept = Math.max(swept, Math.hypot(...v) + Math.hypot(...w) * Math.max(...given(g)[1]));
          f.set([...a.at, 0, q.x, q.y, q.z, q.w, ...v, 0, ...w, 0], k);
        });
        bodies.forEach((b, i) => {
          const t = b.translation(),
            q = b.rotation(),
            v = b.linvel(),
            w = b.angvel(),
            m = b.principalInertia(),
            free = b.isDynamic(),
            volume = own[i].volume,
            k = i * 32;
          f.set([t.x, t.y, t.z, free ? 1 / b.mass() : 0, q.x, q.y, q.z, q.w], k);
          f.set([v.x, v.y, v.z, volume, w.x, w.y, w.z, 0], k + 8);
          f.set(
            [1 / m.x, 1 / m.y, 1 / m.z, 0, 0, 0, 0, own[i].area || 1, 0, 0, 0, own[i].reach],
            k + 16,
          );
        });
        if (sort(f, dt)) forget();
        made ??= build(renderer);
        device!.queue.writeBuffer(made.body, 0, f);
        device!.queue.writeBuffer(made.shape, 0, list);
      }
      made ??= build(renderer);
      const d = device!;
      were = are;
      const fast =
          1.1 *
          Math.hypot(
            quickest,
            ...(pour?.going ?? []),
            thrown,
            swept,
            ...bodies.map((b) => Math.hypot(...(Object.values(b.linvel()) as number[]))),
          ),
        nows = new ArrayBuffer(256 * ticks),
        firsts: [number, number][] = [];
      for (let t = 0; t < ticks; t++) {
        let first = poured;
        if (pour) {
          owed += (Math.PI * pour.wide ** 2 * Math.hypot(...pour.going) * each) / s ** 3;
          const more = Math.min(Math.floor(owed), count - poured);
          owed -= Math.floor(owed);
          first = poured;
          poured += more;
        }
        firsts.push([first, poured]);
        const f = new Float32Array(nows, 256 * t, 36),
          u = new Uint32Array(nows, 256 * t, 36);
        u.set([...n, poured], 0);
        f.set([...from.map((x) => x - h), h], 4);
        f.set([...G, each], 8);
        f.set(
          [
            Math.min(1, 1 - Math.exp(-each * 8) + (thick * each * 4) / h ** 2),
            (thick * each) / h ** 2,
            EACH,
          ],
          12,
        );
        u[15] = shapeCount;
        f.set([...(pour?.from ?? [0, 0, 0]), pour?.wide ?? 0], 16);
        f.set(pour?.going ?? [0, 0, 0], 20);
        u.set([first, poured, tick++, walls ? 1 : 0], 23);
        f[27] = density;
        u.set([nb, dotCount], 28);
        f[30] = 0.02;
        u[31] = 0;
        f[32] = fast;
      }
      d.queue.writeBuffer(made.nows, 0, nows);
      const e = d.createCommandEncoder(),
        groups = Math.ceil(cells / 64),
        acrossX = Math.min(groups, 65535),
        acrossY = Math.ceil(groups / 65535),
        drops = Math.ceil(poured / 64);
      let pass = e.beginComputePass();
      const m = made;
      for (let t = 0; t < ticks; t++) {
        const run = (s: { pipe: GPUComputePipeline; group: GPUBindGroup }, x: number, y = 1) => {
          if (!x) return;
          pass.setPipeline(s.pipe);
          pass.setBindGroup(0, s.group, [256 * t]);
          pass.dispatchWorkgroups(x, y);
        };
        const all = (s: any) => run(s, acrossX, acrossY);
        run(m.spread, drops);
        all(m.settle);
        if (thick) for (let i = 0; i < 8; i++) m.drag.forEach(all);
        all(m.gather);
        for (let i = 0; i < SWEEPS; i++) m.press.forEach(all);
        all(m.ease);
        if (nb) {
          run(m.lean, Math.ceil(dotCount / 64));
          run(m.carry, nb);
        }
        run(m.go, drops);
        pass.end();
        e.clearBuffer(m.many);
        pass = e.beginComputePass();
        run(m.crowd, drops);
        run(m.part, drops);
        if (t === ticks - 1) run(m.dress, Math.ceil(count / 64));
      }
      pass.end();
      if (bodies.length) e.copyBufferToBuffer(m.body, 0, m.back, 0, 128 * bodies.length);
      d.queue.submit([e.finish()]);
      if (!bodies.length) return;
      await m.back.mapAsync(1);
      const f = new Float32Array(m.back.getMappedRange()).slice();
      m.back.unmap();
      bodies.forEach((b, i) => {
        if (!b.isDynamic()) return;
        const k = i * 32 + 20,
          mass = b.mass(),
          [x, y, z] = f.slice(k, k + 3),
          [u, v, w] = f.slice(k + 4, k + 7);
        // dry, so it's as Rapier has it, and may go to sleep
        if (!f[k + 8]) return;
        b.applyImpulse({ x: x * mass, y: y * mass, z: z * mass }, true);
        const a = b.angvel();
        b.setAngvel({ x: a.x + u, y: a.y + v, z: a.z + w }, true);
      });
    },
    dispose() {
      for (const b of parts) b.destroy();
      parts = [];
      for (const a of [place, speed, wide, turn, foam]) (a as any).dispose?.();
    },
  };
}
