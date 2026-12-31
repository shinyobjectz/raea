// Words as solid things in a scene, in any font the film has: `<textGeometry args={["OPEN", { size: 1, depth: 0.2 }]} />`. What
// sets the page's words gives their outlines, and Three.js makes them solid.
import * as THREE from "three/webgpu";
import { trace } from "./draw";
import { outlines } from "./paint";

/** `size` is the letters' size as a font has it, in the scene's own measure, and `font` a family's name, or its file as it's imported. The rest is what
 *  Three.js makes any outline solid with: `bevelSize`, `bevelThickness`, `curveSegments`. */
export type Letters = [
  text: string,
  is?: { font?: string; weight?: number; size?: number; depth?: number } & Omit<
    THREE.ExtrudeGeometryOptions,
    "extrudePath" | "UVGenerator"
  >,
];
/** What's to be made before the next frame is drawn. */
const due = new Map<THREE.BufferGeometry, Letters>();
const own = new WeakSet<object>();
/** How many dots tall letters are when their outline is taken. */
const TALL = 100;

export function letters(args: Letters, geometry = new THREE.BufferGeometry()) {
  own.add(geometry);
  due.set(geometry, args);
  return geometry;
}
export const isLetters = (g: object): g is THREE.BufferGeometry => own.has(g);

/** Makes what's due. Words are centred on where they're put, and the last line stands on it. */
export const written = () =>
  Promise.all(
    [...due].map(async ([geometry, [text, is = {}]]) => {
      due.delete(geometry);
      const { font, weight, size = 1, depth = size / 5, ...rest } = is,
        by = size / TALL,
        { glyphs, middle } = await outlines(`${text}`, { font, weight, size: TALL }),
        foot = Math.max(0, ...glyphs.map((g) => g.y));
      const shapes = glyphs.flatMap(({ d, x, y }) => {
        const path = new THREE.ShapePath(),
          at = ([a, b]: number[]) => [(a + x - middle) * by, (foot - b - y) * by] as const;
        trace(d, (to, { end, bends }) => {
          if (to === "M") path.moveTo(...at(end));
          else if (bends.length === 2)
            path.bezierCurveTo(...at(bends[0]), ...at(bends[1]), ...at(end));
          else if (bends.length) path.quadraticCurveTo(...at(bends[0]), ...at(end));
          else path.lineTo(...at(end));
        });
        return path.toShapes();
      });
      const solid = new THREE.ExtrudeGeometry(shapes, {
        curveSegments: 6,
        bevelEnabled: !!(rest.bevelSize || rest.bevelThickness),
        ...rest,
        depth,
      });
      geometry.dispose();
      geometry.copy(solid.translate(0, 0, -depth / 2));
    }),
  );
