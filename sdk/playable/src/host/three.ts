// A playable's 3D drawn by three.js (raea's three.js host, sdk/r3f/src/three, through scene.ts), tone-mapped by
// Bevy's own curve (tonemap.ts). The export bundles it only for a game whose lint found a 3D kind (PA15).
import * as THREE from "three";
import type { Draw3d } from "./draw3d";
import { Scene3d } from "./scene";
import { Tonemap } from "./tonemap";

export function three3d(canvas: HTMLCanvasElement): Draw3d {
  // the 3D is tone-mapped by its own pass (antialiased in its target) and left transparent where nothing was drawn
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const tonemap = new Tonemap(renderer);
  const scene = new Scene3d();
  return {
    fit(width, height, scale) {
      // the canvas is drawn at the screen's pixels, not the composition's
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1) * scale);
      renderer.setSize(width, height, false);
      tonemap.resize();
      scene.fit(width, height);
    },
    sync(page, seconds) {
      scene.sync(page, seconds);
      return scene.any;
    },
    draw() {
      tonemap.render(scene.scene, scene.camera);
    },
  };
}
