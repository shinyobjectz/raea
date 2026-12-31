// Drawing on a picture. Every point is a share of it, from the left and from the top, so it stays where it was put whatever
// size the picture is.
export type Point = [x: number, y: number];
/** Lines, each from point to point. */
export type Ink = Point[][];
export type Tool = "box" | "arrow" | "pen";

/** What a drag draws. `ratio` is the picture's width over its height, so a circle is round. */
export function shape(tool: Tool, along: Point[], ratio: number): Ink {
  const a = along[0],
    b = along.at(-1)!,
    far = Math.hypot((b[0] - a[0]) * ratio, b[1] - a[1]),
    // from a point, so far at an angle
    out = ([x, y]: Point, angle: number, by: number): Point => [
      Math.max(0, Math.min(1, x + (Math.cos(angle) * by) / ratio)),
      Math.max(0, Math.min(1, y + Math.sin(angle) * by)),
    ];
  // a press is a spot
  if (far < 0.015 && along.length < 6)
    return [Array.from({ length: 17 }, (_, i) => out(a, (i * Math.PI) / 8, 0.02))];
  if (tool === "pen") return [along];
  if (tool === "box") return [[a, [b[0], a[1]], b, [a[0], b[1]], a]];
  const back = Math.atan2(b[1] - a[1], (b[0] - a[0]) * ratio) + Math.PI;
  return [
    [a, b],
    [out(b, back - 0.5, 0.04), b, out(b, back + 0.5, 0.04)],
  ];
}
/** Lines as an SVG path's `d`, in a picture that's 1 by 1. */
export const path = (ink: Ink) =>
  ink.map((l) => `M${l.map((q) => q.join(" ")).join("L")}`).join("");
