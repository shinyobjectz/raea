// A Three.js scene as rays.slang wants it: every point and triangle, the boxes round them, what they're made of and what
// lights them.
import * as THREE from "three/webgpu";

import { explain, inspect } from "./support";
/** Places it might be cut at, and how far down that's worth it: the way there is no longer than rays.slang remembers. */
const CUTS = 12,
  DEEP = 8;
type Tree = { boxes: Float32Array; order: Uint32Array };
/** Boxes in boxes, from the box of each thing: two children side by side, or up to `most` things. */
export function tree(of: Float32Array, most: number): Tree {
  const n = of.length / 6,
    order = Uint32Array.from({ length: n }, (_, i) => i),
    boxes = new Float32Array(Math.max(1, 2 * n) * 8),
    whole = new Uint32Array(boxes.buffer),
    todo = [0, 0, n, 0];
  let next = 1;
  const none = [1e30, 1e30, 1e30, -1e30, -1e30, -1e30],
    /** the box round what's in one, widened by another's */
    widen = (b: number[] | Float32Array, a: ArrayLike<number>, q: number) => {
      for (let k = 0; k < 3; k++) {
        if (a[q + k] < b[k]) b[k] = a[q + k];
        if (a[q + k + 3] > b[k + 3]) b[k + 3] = a[q + k + 3];
      }
    },
    area = ([a, b, c, x, y, z]: number[]) =>
      x < a ? 0 : (x - a) * (y - b) + (y - b) * (z - c) + (z - c) * (x - a),
    middle = (i: number, k: number) => of[order[i] * 6 + k] + of[order[i] * 6 + 3 + k];
  while (todo.length) {
    const deep = todo.pop()!,
      z = todo.pop()!,
      a = todo.pop()!,
      at = todo.pop()! * 8,
      b = [...none],
      c = [...none];
    for (let i = a; i < z; i++) {
      widen(b, of, order[i] * 6);
      for (let k = 0; k < 3; k++) {
        const m = middle(i, k);
        if (m < c[k]) c[k] = m;
        if (m > c[k + 3]) c[k + 3] = m;
      }
    }
    boxes.set(b.slice(0, 3), at);
    boxes.set(b.slice(3), at + 4);
    if (z - a <= most) {
      whole[at + 3] = a;
      whole[at + 7] = z - a;
      continue;
    }
    // cut where a ray would have least to look at, of a few places on each side
    let least = Infinity,
      m = 0,
      put = (_: number) => 0;
    for (let k = 0; k < 3 && deep < DEEP; k++) {
      const wide = c[k + 3] - c[k];
      if (!(wide > 0)) continue;
      const where = (i: number) =>
          Math.min(CUTS - 1, Math.floor(((middle(i, k) - c[k]) / wide) * CUTS)),
        many = Array(CUTS).fill(0),
        round = many.map(() => [...none]);
      for (let i = a; i < z; i++) {
        const w = where(i);
        many[w]++;
        widen(round[w], of, order[i] * 6);
      }
      const after = [...none],
        costs: number[] = [];
      for (let w = CUTS - 1, r = 0; w > 0; w--) {
        widen(after, round[w], 0);
        costs[w] = (r += many[w]) * area(after);
      }
      const before = [...none];
      for (let w = 1, l = 0; w < CUTS; w++) {
        widen(before, round[w - 1], 0);
        const cost = (l += many[w - 1]) * area(before) + costs[w];
        if (cost < least) {
          least = cost;
          m = a + l;
          put = (i) => (where(i) < w ? 0 : 1);
        }
      }
    }
    if (least < Infinity)
      for (let i = a, j = z - 1; i <= j; )
        if (put(i)) {
          const t = order[i];
          order[i] = order[j];
          order[j--] = t;
        } else i++;
    else {
      // far down, or where all are in one place, just halved
      const w = [0, 1, 2].map((k) => c[k + 3] - c[k]),
        k = w.indexOf(Math.max(...w));
      m = (a + z) >> 1;
      const key = (i: number) => of[i * 6 + k] + of[i * 6 + 3 + k];
      order.subarray(a, z).sort((i, j) => key(i) - key(j));
    }
    whole[at + 3] = next;
    todo.push(next, a, m, deep + 1, next + 1, m, z, deep + 1);
    next += 2;
  }
  return { boxes: boxes.subarray(0, next * 8), order };
}

const bytes = (a: any) =>
  a.byteLength % 4
    ? new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    : new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4);
/** A name for what a shape is, so one that's made anew as it was is no other shape. */
function named(g: THREE.BufferGeometry) {
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  const { position, normal, uv, radius, _radius } = g.attributes as any,
    of = [position, normal, uv, radius, _radius, g.index].map((x) => {
      if (!x) return "";
      const all = x.data?.array ?? x.array;
      for (const v of bytes(all)) {
        a = Math.imul(a ^ v, 0x01000193);
        b = Math.imul(b + v, 0x85ebca6b) ^ (b >>> 13);
      }
      return `${all.constructor.name} ${x.count} ${x.offset} ${x.data?.stride}`;
    });
  return `${a} ${b} ${of} ${JSON.stringify(g.groups)}`;
}

/** What a scene says of a line is kept beside it (../scene.ts), as Three.js has no such word. */
const thick = (line: any): number => line.radius ?? line.drawn?.radius ?? 0.001;
/** Round a corner of a hair. */
const SIDES = 4,
  /** as wide, seen from all round, as a round one */
  WIDER = Math.PI / (SIDES * Math.sin(Math.PI / SIDES));
/** Lines as hairs, each a thin tube: what traces rays is quickest at triangles, on every chip. `radius` is the geometry's own,
 *  point by point (Blender's goes by _radius), or the object's. A picture on it goes from its root to its tip. */
function hairs(line: any): THREE.BufferGeometry {
  const g: THREE.BufferGeometry = line.geometry,
    { position: at, uv } = g.attributes as any,
    wide: any = g.attributes.radius ?? g.attributes._radius,
    of = (i: number) => (g.index ? g.index.getX(i) : i),
    many = g.index?.count ?? at.count,
    same = (i: number, j: number) =>
      i === j || (["X", "Y", "Z"] as const).every((k) => at[`get${k}`](i) === at[`get${k}`](j)),
    strands: number[][] = [];
  if (line.isLineSegments)
    for (let i = 0; i + 1 < many; i += 2) {
      const last = strands.at(-1);
      if (last && same(last.at(-1)!, of(i))) last.push(of(i + 1));
      else strands.push([of(i), of(i + 1)]);
    }
  else
    strands.push([
      ...Array.from({ length: many }, (_, i) => of(i)),
      ...(line.isLineLoop ? [of(0)] : []),
    ]);
  const rings = strands.reduce((n, s) => n + s.length, 0),
    points = new Float32Array(rings * SIDES * 3),
    faces = new Float32Array(rings * SIDES * 3),
    uvs = new Float32Array(rings * SIDES * 2),
    index = new Uint32Array((rings - strands.length) * SIDES * 6),
    [p, a, b, t, x, y, n] = Array.from({ length: 7 }, () => new THREE.Vector3());
  let k = 0,
    f = 0;
  for (const s of strands) {
    x.set(0, 0, 0);
    s.forEach((i, j) => {
      p.fromBufferAttribute(at, i);
      a.fromBufferAttribute(at, s[Math.max(j - 1, 0)]);
      b.fromBufferAttribute(at, s[Math.min(j + 1, s.length - 1)]);
      t.subVectors(b, a).normalize();
      // turned no more than it has to be from one to the next
      x.addScaledVector(t, -x.dot(t));
      if (x.lengthSq() < 1e-6) x.set(t.y, t.z, t.x).cross(t);
      x.normalize();
      y.crossVectors(t, x);
      const r = WIDER * (wide ? wide.getX(i) : thick(line));
      for (let c = 0; c < SIDES; c++, k++) {
        const turn = (c * 2 * Math.PI) / SIDES;
        n.copy(x).multiplyScalar(Math.cos(turn)).addScaledVector(y, Math.sin(turn));
        n.toArray(faces, k * 3);
        p.clone()
          .addScaledVector(n, r)
          .toArray(points, k * 3);
        uvs[k * 2] = uv ? uv.getX(i) : j / (s.length - 1);
        uvs[k * 2 + 1] = uv ? uv.getY(i) : 0.5;
        if (j === s.length - 1) continue;
        const d = c === SIDES - 1 ? 1 - SIDES : 1;
        index.set([k, k + d, k + SIDES, k + d, k + d + SIDES, k + SIDES], f);
        f += 6;
      }
    });
  }
  const tubes = new THREE.BufferGeometry();
  tubes.setAttribute("position", new THREE.BufferAttribute(points, 3));
  tubes.setAttribute("normal", new THREE.BufferAttribute(faces, 3));
  tubes.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return tubes.setIndex(new THREE.BufferAttribute(index, 1));
}

type Shape = { is: string; points: Float32Array; triangles: Uint32Array; boxes: Float32Array };
const v = new THREE.Vector3();
/** A mesh's points and triangles, as they are now. */
function shape(mesh: any, is: string, boxed: boolean): Shape {
  const g: THREE.BufferGeometry = mesh.isLine ? hairs(mesh) : mesh.geometry,
    { position, uv } = g.attributes as any,
    n: number = position.count,
    points = new Float32Array(n * 8),
    moves = mesh.isSkinnedMesh || mesh.morphTargetInfluences?.length;
  let normal: any = g.attributes.normal;
  const index = g.index,
    count = Math.floor((index?.count ?? n) / 3),
    all = Uint32Array.from({ length: count * 3 }, (_, i) => (index ? index.getX(i) : i));
  for (let i = 0; i < n; i++) {
    if (moves) mesh.getVertexPosition(i, v);
    else v.fromBufferAttribute(position, i);
    points.set([v.x, v.y, v.z, uv ? uv.getX(i) : 0], i * 8);
  }
  if (moves || !normal) {
    const bent = new THREE.BufferGeometry();
    bent.setAttribute(
      "position",
      new THREE.BufferAttribute(
        Float32Array.from({ length: n * 3 }, (_, i) => points[Math.floor(i / 3) * 8 + (i % 3)]),
        3,
      ),
    );
    if (index) bent.setIndex(index);
    bent.computeVertexNormals();
    normal = bent.attributes.normal;
  }
  for (let i = 0; i < n; i++)
    points.set([normal.getX(i), normal.getY(i), normal.getZ(i), uv ? uv.getY(i) : 0], i * 8 + 4);
  const its = new Uint32Array(count);
  for (const { start, count: many, materialIndex } of Array.isArray(mesh.material) ? g.groups : [])
    its.fill(materialIndex ?? 0, Math.floor(start / 3), Math.floor((start + many) / 3));
  const { boxes, order } = boxed
    ? tree(
        (() => {
          const of = new Float32Array(count * 6);
          for (let i = 0; i < count; i++)
            for (let k = 0; k < 3; k++) {
              const [a, b, c] = [0, 1, 2].map((j) => points[all[i * 3 + j] * 8 + k]);
              of[i * 6 + k] = Math.min(a, b, c);
              of[i * 6 + 3 + k] = Math.max(a, b, c);
            }
          return of;
        })(),
        3,
      )
    : { boxes: new Float32Array(0), order: Uint32Array.from({ length: count }, (_, i) => i) };
  const triangles = new Uint32Array(count * 4);
  order.forEach((t, i) => {
    triangles.set([all[t * 3], all[t * 3 + 1], all[t * 3 + 2], its[t]], i * 4);
  });
  return { is, points, triangles, boxes };
}

/** Where a thing is: its three rows. */
type Rows = number[];
/** How the camera and what's seen have moved since the frame before. */
export type Moves = {
  /** how much of that time the shutter's open for */
  open: number;
  /** whether it's somewhere else altogether, which is a cut and no movement */
  jumps: (now: Rows, was: Rows) => boolean;
};
/** How many moments a frame's movement is made of. rays.cpp and rays.slang have a world for each. */
const MOMENTS = 8;
export type Packed = {
  /** how many times over the things are there, and how many they are */
  moments: number;
  many: number;
  /** the camera's somewhere else altogether */
  cut: boolean;
  /** Whether there is nothing in 3D. */
  none: boolean;
  points?: Float32Array;
  triangles?: Uint32Array;
  /** of each shape, its first triangle and how many */
  shapes: Uint32Array;
  /** the boxes round the things, which change as they move, then those in each shape */
  boxes: Float32Array;
  things: Float32Array;
  stuffs: Float32Array;
  lamps: Float32Array;
  pictures?: Uint32Array;
  sky: number[];
  ground: number[];
  up: number[];
  lets: boolean;
};
const THING = 28,
  STUFF = 20,
  LAMP = 20;
/** Packs a scene, frame after frame. `boxed` is for where the chip can't find what a ray meets by itself. */
export function packer(boxed: boolean, context?: () => string) {
  let shapes = new Map<string, Shape>(),
    laid = "",
    drawn = "",
    was = new Map<string, Rows>();
  const known = new WeakMap<THREE.BufferGeometry, { as: string; name: string }>();
  const starts = new Map<string, [triangle: number, box: number, shape: number]>();
  let inner = new Float32Array(0);
  const rowsOf = ({ elements: e }: THREE.Matrix4): Rows => [
      ...[e[0], e[4], e[8], e[12]],
      ...[e[1], e[5], e[9], e[13]],
      ...[e[2], e[6], e[10], e[14]],
    ],
    at = new THREE.Matrix4(),
    /** each of what a mesh puts in the scene */
    places = (mesh: any): [name: string, at: THREE.Matrix4][] =>
      mesh.isInstancedMesh
        ? Array.from({ length: mesh.count }, (_, i) => {
            mesh.getMatrixAt(i, at);
            return [`${mesh.uuid} ${i}`, at.clone().premultiply(mesh.matrixWorld)];
          })
        : [[mesh.uuid, mesh.matrixWorld]];
  /** Where everything is before a frame that's the first to be drawn. */
  const before = (scene: THREE.Scene) => {
    was.clear();
    scene.traverseVisible((o: any) => {
      if (o.isMesh || o.isLine) for (const [name, at] of places(o)) was.set(name, rowsOf(at));
    });
  };
  const pack = (scene: THREE.Scene, moves?: Moves): Packed => {
    const { meshes, lights } = inspect(scene, (p) => {
      throw new Error((context?.() ?? "") + explain(p));
    });
    // what's there, each shape once
    const now = new Map<string, Shape>(),
      stuffs: number[] = [],
      seen = new Map<any, { first: number; lets: boolean }>(),
      maps = new Map<string, any>(),
      things: { at: THREE.Matrix4; shape: string; stuff: number; name: string; lets: boolean }[] =
        [];
    /** Where a picture is among those there are. */
    const picture = (t: any, plain = false) => {
      if (!t) return -1;
      const name = `${t.uuid} ${t.version} ${plain}`;
      if (!maps.has(name)) maps.set(name, { t, plain });
      return [...maps.keys()].indexOf(name);
    };
    /** Puts it with the rest, and says whether it lets light through. */
    const stuff = (m: any) => {
      const unlit = m.isMeshBasicMaterial,
        soft = m.transparent || m.alphaTest > 0,
        through = m.transmission ?? 0,
        glow = m.emissive?.clone().multiplyScalar(m.emissiveIntensity ?? 1) ?? { r: 0, g: 0, b: 0 },
        far = m.attenuationDistance ?? Infinity,
        takes = (["r", "g", "b"] as const).map((k) =>
          Number.isFinite(far) ? -Math.log(Math.max(m.attenuationColor[k], 1e-4)) / far : 0,
        );
      const maps = [
        picture(m.map, !soft),
        picture(m.roughnessMap ?? m.metalnessMap),
        picture(m.normalMap),
        picture(m.emissiveMap),
      ];
      stuffs.push(
        m.color.r,
        m.color.g,
        m.color.b,
        unlit ? 1 : (m.roughness ?? (m.isLineBasicMaterial ? 0.4 : 1)),
        m.metalness ?? 0,
        through,
        m.ior ?? 1.5,
        soft ? m.opacity : 1,
        glow.r,
        glow.g,
        glow.b,
        unlit ? 1 : 0,
        ...takes,
        m.side === THREE.DoubleSide ? 1 : 0,
        ...maps,
      );
      return soft || through > 0;
    };
    for (const mesh of meshes) {
      const g = mesh.geometry,
        p = g.attributes.position;
      if (!p || !(g.index?.count ?? p.count)) continue;
      const moves = mesh.isSkinnedMesh || mesh.morphTargetInfluences?.length,
        as = `${p.id} ${p.version} ${p.data?.version} ${g.index?.id} ${g.index?.version}`;
      if (known.get(g)?.as !== as) known.set(g, { as, name: named(g) });
      const name = `${known.get(g)!.name} ${mesh.isLine ? `${mesh.type} ${thick(mesh)}` : ""} ${Array.isArray(mesh.material) && g.groups.length}${moves ? ` ${mesh.uuid} ${mesh.skeleton?.boneMatrices?.join() ?? ""} ${mesh.morphTargetInfluences ?? ""}` : ""}`;
      if (moves) mesh.skeleton?.update();
      if (!now.has(name)) now.set(name, shapes.get(name) ?? shape(mesh, name, boxed));
      if (!seen.has(mesh.material))
        seen.set(mesh.material, {
          first: stuffs.length / STUFF,
          lets: [mesh.material].flat().map(stuff).some(Boolean),
        });
      const { first, lets } = seen.get(mesh.material)!;
      for (const [its, at] of places(mesh))
        things.push({ at, shape: name, stuff: first, name: its, lets });
    }
    shapes = now;
    const n = things.length,
      top = boxed ? Math.max(2 * n, 1) : 0,
      layout = `${[...now.keys()].join("\n")}\n${top}`;
    let points: Float32Array | undefined, triangles: Uint32Array | undefined;
    if (layout !== laid) {
      laid = layout;
      starts.clear();
      const all = [...now.values()],
        sum = (f: (s: Shape) => number) => all.reduce((t, s) => t + f(s), 0);
      points = new Float32Array(sum((s) => s.points.length) || 8);
      triangles = new Uint32Array(sum((s) => s.triangles.length) || 4);
      inner = new Float32Array(top * 8 + sum((s) => s.boxes.length));
      const whole = new Uint32Array(inner.buffer);
      let p = 0,
        t = 0,
        b = top * 8;
      all.forEach((s, i) => {
        starts.set(s.is, [t / 4, b / 8, i]);
        points!.set(s.points, p);
        for (let k = 0; k < s.triangles.length; k++)
          triangles![t + k] = s.triangles[k] + (k % 4 === 3 ? 0 : p / 8);
        inner.set(s.boxes, b);
        for (let k = b; k < b + s.boxes.length; k += 8)
          whole[k + 3] += whole[k + 7] ? t / 4 : b / 8;
        p += s.points.length;
        t += s.triangles.length;
        b += s.boxes.length;
      });
    }
    const then = new Map<string, Rows>(),
      all = things.map(({ at, name }) => {
        const r = rowsOf(at),
          w = was.get(name) ?? r;
        then.set(name, r);
        return { r, w, jumps: !!moves?.jumps(r, w) };
      }),
      cut = all.filter((t) => t.jumps).length * 2 > n,
      still = ({ r, w, jumps }: (typeof all)[number]) =>
        jumps || r.every((x, k) => Math.abs(x - w[k]) < 1e-7),
      moments = moves?.open && !cut && !all.every(still) ? MOMENTS : 1,
      rows = new Float32Array(Math.max(n, 1) * moments * THING),
      of = new Uint32Array(rows.buffer),
      round = new Float32Array(n * 6).map((_, k) => (k % 6 < 3 ? Infinity : -Infinity));
    was = then;
    for (let m = 0; m < moments; m++)
      things.forEach(({ shape, stuff, lets }, i) => {
        const { r: now, w, jumps } = all[i],
          late = moments > 1 && !jumps ? moves!.open * (1 - (m + 0.5) / moments) : 0,
          r = late ? now.map((x, k) => x + (w[k] - x) * late) : now,
          [t, b, k] = starts.get(shape)!,
          to = (m * n + i) * THING;
        rows.set(r, to);
        rows.set(w, to + 12);
        of.set([t, b, stuff, lets ? k + 2 ** 31 : k], to + 24);
        if (boxed)
          for (let k = 0; k < 3; k++) {
            let lo = r[k * 4 + 3],
              hi = lo;
            for (let c = 0; c < 3; c++) {
              const x = r[k * 4 + c] * inner[b * 8 + c],
                y = r[k * 4 + c] * inner[b * 8 + 4 + c];
              lo += Math.min(x, y);
              hi += Math.max(x, y);
            }
            round[i * 6 + k] = Math.min(round[i * 6 + k], lo);
            round[i * 6 + 3 + k] = Math.max(round[i * 6 + 3 + k], hi);
          }
      });
    if (boxed && n) {
      const { boxes, order } = tree(round, 1),
        whole = new Uint32Array(boxes.buffer);
      for (let k = 0; k < boxes.length; k += 8)
        if (whole[k + 7]) whole[k + 3] = order[whole[k + 3]];
      inner.set(boxes);
    } else if (boxed) inner.set([1e30, 1e30, 1e30, 0, -1e30, -1e30, -1e30, 0]);
    // what lights it
    const sky = [0, 0, 0],
      ground = [0, 0, 0],
      up = [0, 1, 0],
      lamps: number[][] = [];
    for (const l of lights) {
      const c = [l.color.r, l.color.g, l.color.b].map((x) => x * l.intensity),
        p = v.setFromMatrixPosition(l.matrixWorld).toArray(),
        to = l.target
          ? new THREE.Vector3()
              .setFromMatrixPosition(l.target.matrixWorld)
              .sub(v)
              .normalize()
              .toArray()
          : [0, -1, 0];
      if (l.isAmbientLight || l.isHemisphereLight) {
        // as much on a face as there is from everywhere over it
        const under = l.isHemisphereLight
          ? [l.groundColor.r, l.groundColor.g, l.groundColor.b].map((x) => x * l.intensity)
          : c;
        for (let k = 0; k < 3; k++) {
          sky[k] += c[k] / Math.PI;
          ground[k] += under[k] / Math.PI;
        }
        if (l.isHemisphereLight) up.splice(0, 3, ...v.normalize().toArray());
      } else if (l.isRectAreaLight) {
        const x = new THREE.Vector3()
            .setFromMatrixColumn(l.matrixWorld, 0)
            .multiplyScalar(l.width / 2),
          y = new THREE.Vector3()
            .setFromMatrixColumn(l.matrixWorld, 1)
            .multiplyScalar(l.height / 2),
          faces = new THREE.Vector3().setFromMatrixColumn(l.matrixWorld, 2).normalize().negate();
        const area = 4 * x.length() * y.length();
        lamps.push([
          ...p,
          0,
          ...x.toArray(),
          area,
          ...y.toArray(),
          0,
          ...faces.toArray(),
          0,
          ...c,
          area,
        ]);
      } else if (l.isDirectionalLight)
        // about four times as wide as the sun, for an edge to its shadows
        lamps.push([...p, 2, 0, 0, 0, 0.02, 0, 0, 0, 0, ...to, 0, ...c, 1]);
      else if (l.isPointLight || l.isSpotLight)
        lamps.push([
          ...p,
          l.isSpotLight ? 3 : 1,
          l.decay,
          l.distance,
          0,
          0,
          l.isSpotLight ? Math.cos(l.angle) : 0,
          l.isSpotLight ? Math.cos(l.angle * (1 - l.penumbra)) + 1e-4 : 0,
          0,
          0,
          ...to,
          0,
          ...c,
          1,
        ]);
    }
    const names = [...maps.keys()].join();
    let pictures: Uint32Array | undefined;
    if (names !== drawn || !names) {
      drawn = names;
      let at = maps.size * 8;
      const all = new Uint32Array(
          [...maps.values()].reduce((t, { t: { image: i } }) => t + i.width * i.height, at) || 1,
        ),
        parts = new Float32Array(all.buffer);
      [...maps.values()].forEach(({ t, plain }, i) => {
        const { width, height, data } = t.image,
          bytes = new Uint32Array(new Uint8Array(data).buffer);
        all.set(bytes.subarray(0, width * height), at);
        all.set(
          [
            at,
            width,
            height,
            (t.colorSpace === THREE.SRGBColorSpace ? 1 : 0) |
              (t.wrapS === THREE.ClampToEdgeWrapping ? 2 : 0) |
              (plain ? 4 : 0) |
              (t.magFilter === THREE.NearestFilter ? 8 : 0),
          ],
          i * 8,
        );
        const { x, y } = t.repeat,
          o = t.offset;
        parts.set(t.flipY ? [x, -y, o.x, 1 - o.y] : [x, y, o.x, o.y], i * 8 + 4);
        at += width * height;
      });
      pictures = all;
    }
    return {
      moments,
      many: n,
      cut,
      none: !n,
      points,
      triangles,
      shapes: Uint32Array.from(
        [...now.values()].flatMap((s) => [starts.get(s.is)![0], s.triangles.length / 4]),
      ),
      boxes: inner,
      things: rows,
      stuffs: Float32Array.from(stuffs.length ? stuffs : Array(STUFF).fill(0)),
      lamps: Float32Array.from(lamps.length ? lamps.flat() : Array(LAMP).fill(0)),
      pictures,
      sky,
      ground,
      up,
      lets: things.some((t) => t.lets),
    };
  };
  return { pack, before };
}
