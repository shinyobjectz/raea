// What a tag takes: a page element's style and attributes, a Three.js class's own properties, or one of raea's three.
import type * as THREE from "three/webgpu";
import type { Letters } from "./letters";
import type { ModelProps } from "./model";
import type { Shaded } from "./shader";
import type { Style, SoundProps, VideoProps } from "./scene";

type Tuple<T> = T extends THREE.Quaternion
  ? [number, number, number, number]
  : T extends THREE.Vector3 | THREE.Euler
    ? [number, number, number] | number
    : T extends THREE.Vector2
      ? [number, number] | number
      : T extends THREE.Color
        ? THREE.ColorRepresentation
        : T;
type Props<T> = {
  [K in keyof T]?: T[K] extends (...a: infer A) => unknown
    ? A | (K extends "lookAt" ? [number, number, number] : never)
    : Tuple<T[K]>;
};
type Three = {
  [K in keyof typeof THREE as K extends string
    ? Uncapitalize<K>
    : never]: (typeof THREE)[K] extends new (
    ...a: infer A
  ) => infer T
    ? Props<T> & {
        args?: Partial<A>;
        onClick?: (at: { x: number; y: number; point: THREE.Vector3 }) => void;
        children?: unknown;
      } & (T extends THREE.Line
          ? {
              /** how thick a hair is, where light's followed */
              radius?: number;
            }
          : unknown)
    : never;
};
type Tag = {
  style?: Style;
  class?: string;
  id?: string;
  depth?: number;
  onClick?: (at: { x: number; y: number }) => void;
  children?: unknown;
};
type Html = Record<"div" | "span" | "b" | "i", Tag & Record<string, unknown>> & {
  img: Tag & { src: string };
};
/** What an <svg> is drawn with, by SVG's own names, dashed or not. Words go in a <div> over it. */
type Drawn = Record<
  | "svg"
  | "g"
  | "path"
  | "circle"
  | "ellipse"
  | "rect"
  | "polygon"
  | "polyline"
  | "defs"
  | "linearGradient"
  | "radialGradient"
  | "stop"
  | "clipPath"
  | "mask"
  | "pattern"
  | "use",
  Tag & Record<string, unknown>
>;

export namespace JSX {
  // whatever Solid takes as a child, and what a Three.js property holds
  type Element = any;
  interface ElementChildrenAttribute {
    children: unknown;
  }
  interface IntrinsicElements extends Omit<Three, keyof Html | keyof Drawn | "line">, Html, Drawn {
    line: Three["line"] & Record<string, unknown>;
    video: VideoProps;
    sound: SoundProps;
    music: SoundProps;
    /** Words as a solid thing, centred on where they're put and standing on it, in any font the film has. */
    textGeometry: { args: Letters; attach?: string };
    /** Something made in code: an object, or a shape or a material for what it's in. */
    primitive: { object: unknown; [property: string]: unknown };
    model: ModelProps & Omit<Three["group"], "args">;
    effect: Shaded;
    color: { attach?: string; args: [THREE.ColorRepresentation] };
  }
}
