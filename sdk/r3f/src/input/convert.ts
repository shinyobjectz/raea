// What every converter of a three.js scene into raea's parts shares: a warning said once a session for each thing it
// leaves out or draws differently, and a three colour as raea's hex.
import type * as THREE from "three";

const warned = new Set<string>();
export function warnOnce(k: string, why: string) {
  if (warned.has(k)) return;
  warned.add(k);
  console.warn(`raea/r3f: ${k} ${why}`);
}

export const hex = (c: THREE.Color) => "#" + c.getHexString();
