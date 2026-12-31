// Models from Blender and the like (.glb), loaded before the film starts and moved by its clock.
import { readFileSync } from "node:fs";
import * as THREE from "three/webgpu";
import { output, sRGBTransferOETF, select, uniform, vec4 } from "three/tsl";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ffmpeg } from "./ffmpeg.ts";
import { clone } from "three/addons/utils/SkeletonUtils.js";

/** Whether the 3D stays light until all of it is drawn, as it does where a scene draws itself. */
export const asLight = uniform(0);
/** Lit in linear light, then mixed as a browser mixes a page. One for every material, or each would build a shader of its own. */
export const onPage = vec4(
  select(asLight.greaterThan(0.5), output.rgb, sRGBTransferOETF(output.rgb as any) as any),
  output.a,
);
/** What glass sees behind it is taken from the picture so far, which is as a page has it, so it's made light again. */
const behind = (THREE as any).ViewportTextureNode.prototype,
  { generateSnippet } = behind;
behind.generateSnippet = function (builder: any, ...rest: any[]) {
  const seen = generateSnippet.call(this, builder, ...rest);
  if (this.value.isDepthTexture) return seen;
  const by = (select as any)(asLight.greaterThan(0.5), 1, 2.2).build(builder, "float");
  return `pow( max( ${seen}, vec4<f32>( 0.0 ) ), vec4<f32>( vec3<f32>( ${by} ), 1.0 ) )`;
};
/** `play` is the name of one of its animations, `at` the second of it shown. */
export type ModelProps = { src: string; play?: string; at?: number };
const loaded = new Map<string, GLTF>();
// a model's pictures come through the same door as every other file
Object.assign(globalThis, {
  createImageBitmap: async (blob: Blob) => {
    const stdout = await ffmpeg(
        "-i pipe:0 -frames:v 1 -c:v pam -pix_fmt rgba -f image2pipe -".split(" "),
        new Uint8Array(await blob.arrayBuffer()),
      ),
      head = stdout.indexOf("ENDHDR\n") + 7;
    const [width, height] = ["WIDTH", "HEIGHT"].map(
      (k) => +stdout.toString("latin1", 0, head).match(new RegExp(`${k} (\\d+)`))![1],
    );
    return { width, height, data: new Uint8ClampedArray(stdout.subarray(head)), close() {} };
  },
});
export async function loadModel(src: string) {
  const b = readFileSync(src),
    gltf = await new GLTFLoader().parseAsync(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer,
      "",
    );
  gltf.scene.traverse((o: any) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    for (const m of [o.material].flat()) {
      m.outputNode = onPage;
      for (const k in m)
        if (m[k]?.isTexture && m[k].image?.data) {
          const t = m[k],
            d = new THREE.DataTexture(t.image.data, t.image.width, t.image.height);
          for (const p of [
            "wrapS",
            "wrapT",
            "magFilter",
            "minFilter",
            "colorSpace",
            "generateMipmaps",
            "channel",
          ] as const)
            (d as any)[p] = t[p];
          d.repeat.copy(t.repeat);
          d.offset.copy(t.offset);
          d.rotation = t.rotation;
          d.needsUpdate = true;
          m[k] = d;
        }
    }
  });
  loaded.set(src, gltf);
}
export function model(props: ModelProps) {
  const gltf = loaded.get(props.src);
  if (!gltf) throw new Error(`<model> needs its file imported: import thing from "./thing.glb"`);
  const node = clone(gltf.scene) as any,
    mixer = new THREE.AnimationMixer(node);
  let now: THREE.AnimationAction | undefined, name: string | undefined;
  node.pose = (p: ModelProps, seconds: number) => {
    if (p.play !== name) {
      name = p.play;
      now?.stop();
      now = undefined;
      const found = gltf.animations.find((a) => a.name === name);
      if (name && !found)
        throw new Error(
          `no animation "${name}": it has ${gltf.animations.map((a) => a.name).join(", ") || "none"}`,
        );
      if (found) now = mixer.clipAction(found).play();
    }
    if (now) mixer.setTime(p.at ?? seconds);
  };
  return node;
}
