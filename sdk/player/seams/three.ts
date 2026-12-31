// Three.js as it is, but one renderer is kept from film to film, with every shader it has made.
import { WebGPURenderer as Real } from "three/webgpu";

export * from "three/webgpu";
const made = new Map<boolean, Real>();
export function WebGPURenderer(o: { antialias: boolean }) {
  return made.get(o.antialias) ?? made.set(o.antialias, new Real(o as any)).get(o.antialias);
}
