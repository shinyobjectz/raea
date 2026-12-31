// What a shader comes to, without its picture: the code Three.js makes of it, and every number and picture that code is
// given at a frame. Two that are told alike look alike, so what one video has drawn another can show.
import { createHash } from "node:crypto";
import { screenUV, texture, vec4 } from "three/tsl";
import * as THREE from "three/webgpu";
import { canvas, device } from "./gpu";
import { nodes, type Shaded } from "./shader";

type Told = (f: number, fps: number, values: Shaded["values"]) => string | undefined;
const md5 = (...of: (string | ArrayBufferView)[]) => {
  const h = createHash("md5");
  for (const x of of) h.update(x as any).update("\n");
  return h.digest("hex");
};
/** A picture a shader has of its own, like a table of colours. Those that are drawn meanwhile can't be told. */
const pictures = new WeakMap<object, string>();
const picture = (t: any): string | undefined => {
  const { data, width, height, depth } = t.image ?? {};
  if (t.isRenderTargetTexture || !ArrayBuffer.isView(data)) return;
  const had = pictures.get(t.source);
  if (had) return had;
  const is = md5(
    data,
    JSON.stringify([
      width,
      height,
      depth,
      t.format,
      t.type,
      t.minFilter,
      t.magFilter,
      t.wrapS,
      t.wrapT,
    ]),
  );
  pictures.set(t.source, is);
  return is;
};

let gl: any,
  ready: Promise<unknown> | undefined,
  drawings = 1e6;
const camera = new THREE.PerspectiveCamera(),
  flat = new THREE.PlaneGeometry(1, 1),
  /** where the video's own picture will be */
  blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
camera.position.z = 1;
async function read({ shader, values }: Shaded): Promise<Told> {
  gl ??= new THREE.WebGPURenderer({ canvas: canvas(4, 4), device } as any);
  await (ready ??= gl.init());
  const its = nodes(values),
    at = (p: any) => texture(blank, p).rgb,
    material = new THREE.MeshBasicNodeMaterial(),
    mesh = new THREE.Mesh(flat, material);
  material.colorNode = vec4(shader!({ uv: screenUV, rgb: at(screenUV), sample: at }, its.all), 1);
  let of: any;
  const { _nodes: made } = gl,
    { getForRender } = made;
  // the same code isn't taken from another: that one has numbers of its own
  made.nodeBuilderCache.clear();
  made.getForRender = (o: any, ...more: any[]) => {
    // there's another, which has the whole on the canvas
    if (o.material === material) of = o;
    return getForRender.call(made, o, ...more);
  };
  try {
    gl.render(mesh, camera);
  } finally {
    made.getForRender = getForRender;
  }
  const state = of.getNodeBuilderState(),
    code = md5(state.fragmentShader),
    given = of.getBindings().flatMap((g: any) => g.bindings);
  return (f, fps, now) => {
    // what draws something of its own first
    if (state.updateBeforeNodes.length || state.updateAfterNodes.length) return;
    its.set(now);
    // each counts as another drawing, for what goes by the time to be asked again
    Object.assign(made.nodeFrame, {
      frameId: f + 1,
      renderId: ++drawings,
      time: f / fps,
      deltaTime: 1 / fps,
    });
    made.updateForRender(of);
    const all = [code];
    for (const b of given) {
      if (b.isSampledTexture) {
        const t = b.textureNode.value,
          is = t === blank ? "it" : picture(t);
        if (!is) return;
        all.push(is);
      } else if (b.isUniformsGroup)
        for (const u of b.uniforms) {
          const v = u.getValue();
          all.push(`${u.name} ${v?.toArray?.() ?? v}`);
        }
      else if (b.isUniformBuffer) all.push(md5(b.buffer));
      // how it's looked at, which is the picture's own
      else if (!b.isSampler) return;
    }
    return md5(...all);
  };
}
const known = new WeakMap<object, Promise<Told>>();
/** What the shader of a tag comes to at a frame, or nothing where that can't be told. */
export async function told(of: { props: Shaded }, f: number, fps: number) {
  if (!known.has(of)) known.set(of, read(of.props));
  return (await known.get(of)!)(f, fps, of.props.values);
}
