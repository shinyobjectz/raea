// What's left of Three.js for a film of footage, words and pictures: every surface is a flat picture before the camera, so
// where scene.ts puts each one is all there is to know, and gpu.ts draws them. Anything more needs the whole player.
import { type Surface, world } from "../../../scene";
import { draw, forget } from "./gpu";

const more = (): never => {
  throw new Error("this film draws in 3D or with a shader, which needs the whole player");
};
class Numbers {
  x = 0;
  y = 0;
  z = 0;
  w = 0;
  constructor(...of: number[]) {
    this.set(...of);
  }
  set(x = 0, y = 0, z = 0, w = 0) {
    Object.assign(this, { x, y, z, w });
    return this;
  }
  applyMatrix4() {
    return this;
  }
}
export { Numbers as Vector2, Numbers as Vector3, Numbers as Vector4 };
/** A turn about the way the camera looks, which is the only one there is. */
export class Quaternion {
  turn = 0;
  setFromRotationMatrix() {
    this.turn = 0;
    return this;
  }
  setFromAxisAngle(_: unknown, turn: number) {
    this.turn = turn;
    return this;
  }
  multiply({ turn }: Quaternion) {
    this.turn += turn;
    return this;
  }
}
class Thing {
  children: any[] = [];
  userData: any = {};
  position = new Numbers();
  scale = new Numbers();
  quaternion = new Quaternion();
  visible = true;
  renderOrder = 0;
  add(o: any) {
    this.children.push(o);
  }
  remove(o: any) {
    this.children.splice(this.children.indexOf(o), 1);
  }
  traverse() {}
  updateMatrixWorld() {}
}
export { Thing as Scene };
export class Mesh extends Thing {
  geometry: unknown;
  material: any;
  constructor(geometry: unknown, material: unknown) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}
export class PlaneGeometry {}
export class MeshBasicNodeMaterial {
  dispose() {}
}
export class PerspectiveCamera extends Thing {
  isPerspectiveCamera = true;
  fov: number;
  aspect: number;
  near: number;
  far: number;
  constructor(fov: number, aspect: number, near: number, far: number) {
    super();
    Object.assign(this, { fov, aspect, near, far });
    this.fov = fov;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
  }
  updateProjectionMatrix() {}
}
export class DataTexture {
  image: { data: Uint8Array; width: number; height: number };
  needsUpdate = false;
  constructor(data: Uint8Array, width: number, height: number) {
    this.image = { data, width, height };
  }
  dispose() {
    forget(this);
  }
}
export class WebGPURenderer {
  shadowMap = {};
  _nodes = { nodeFrame: {} };
  _background = { get: () => ({}) };
  async init() {}
  setPixelRatio() {}
  setSize() {}
  setClearColor() {}
  updateFrame() {}
  render(_: unknown, camera: PerspectiveCamera) {
    const { W, H } = world,
      upright = 2 * Math.tan((camera.fov * Math.PI) / 360);
    draw(
      [...world.surfaces]
        .filter((s) => s.mesh.visible)
        .sort((a, b) => a.mesh.renderOrder - b.mesh.renderOrder)
        .map((s: Surface) => {
          const { position, scale, quaternion } = s.mesh as unknown as Mesh,
            k = (upright * -position.z) / H;
          return {
            // from the middle of the picture, in its own pixels, up
            at: [position.x / k, position.y / k],
            size: [scale.x / k, scale.y / k],
            turn: quaternion.turn,
            opacity: s.opacity.value,
            words: s.texture as unknown as DataTexture | undefined,
            clip: s.clip as any,
            of: [W, H],
          };
        }),
    );
  }
}
export const CustomBlending = 0,
  OneFactor = 0,
  OneMinusSrcAlphaFactor = 0,
  LinearFilter = 0,
  LinearSRGBColorSpace = "";

// three/tsl: a surface says what its colour is, and here it always is its picture
const colour: any = { mul: () => colour };
export const vec4 = () => colour,
  texture = () => colour,
  uniform = (value: unknown) => ({ value });
export {
  more as clone,
  more as convertToTexture,
  more as float,
  more as Fn,
  more as GLTFLoader,
  more as If,
  more as LUTCubeLoader,
  more as luminance,
  more as mix,
  more as neutralToneMapping,
  more as pass,
  more as RenderPipeline,
  more as screenUV,
  more as select,
  more as sRGBTransferEOTF,
  more as sRGBTransferOETF,
  more as texture3D,
  more as uv,
  more as vec2,
  more as vec3,
};
