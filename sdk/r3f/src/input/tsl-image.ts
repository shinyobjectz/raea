// A standalone Three compute graph for raea's <Compute>. The native target owns its image and buffer slots.
// Only the binding declarations and accesses change. The dispatch body is Three's WGSLNodeBuilder output.
import { NodeFrame, StorageTexture, UnsignedByteType } from "three/webgpu";
import { computeBuilder, uniformFields, valuesOf, workgroupsOf, type ComputeNodeLike } from "./tsl-compute";
import { standIn } from "./tsl";
import { isStorage } from "./tsl-storage";
import { Unsupported, structs, word } from "./tsl-wgsl";

/** A named rgba8unorm storage image. Write it with textureStore and sample the same object with texture(). */
export function tslStorageTexture(name: string, width: number, height: number) {
  if (!/^[a-zA-Z0-9_-]+$/.test(name) || ![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Unsupported("tslStorageTexture needs a name and two positive integer dimensions");
  }
  const t = new StorageTexture(width, height);
  t.type = UnsignedByteType;
  t.flipY = false;
  t.userData.src = `render:${name}:${width}x${height}`;
  return t;
}

function lower(node: ComputeNodeLike) {
  const b = computeBuilder(node);
  const buffers: Record<string, number[]> = {};
  const images: Record<string, string> = {};
  const fields = uniformFields(b);
  const values = { fields, frame: new NodeFrame(), updates: b.updateNodes };
  const types = structs(b.computeShader);
  const integer = new Map<string, string>();
  let source = b.computeShader;
  for (const { name, node: input, type } of b.uniforms?.compute ?? []) {
    const v = input?.value;
    if (type === "storageBuffer") {
      if (!isStorage(v) || v.itemSize !== 1 || !(v.array instanceof Float32Array)) {
        throw new Unsupported("tslCompute buffers are scalar float storage attributes");
      }
      buffers[name] = Array.from(v.array);
    }
    if (type === "storageTexture") {
      if (!(v instanceof StorageTexture) || typeof v.userData.src !== "string" || !v.userData.src.startsWith("render:")) {
        throw new Unsupported("tslCompute writes a named tslStorageTexture");
      }
      const src = v.userData.src;
      if (Object.values(images).some(x => x.split(":")[1] === src.split(":")[1])) {
        throw new Unsupported("tslCompute cannot bind the same output image twice");
      }
      images[name] = src;
    }
  }
  // A native compute owns scalar float arrays, writable 2D images and float/vector uniform slots.
  // Refuse any binding we cannot represent, before sending a partial kernel to the GPU.
  source = source.replace(/@binding\(\s*\d+\s*\)\s*@group\(\s*\d+\s*\)\s*var(?:<([^>]+)>)?\s+(\w+)\s*:\s*([^;]+);/g,
    (_, storage: string | undefined, name: string, decl: string) => {
      const type = decl.replace(/\s/g, "");
      if (Object.hasOwn(buffers, name) && storage?.startsWith("storage")) {
        if (!/^array<\s*f32\s*>$/.test(types.get(type)?.get("value") ?? "")) {
          throw new Unsupported("tslCompute buffers are scalar float storage attributes");
        }
        return "";
      }
      if (Object.hasOwn(images, name) && type === "texture_storage_2d<rgba8unorm,write>") return "";
      if (storage === "uniform" && fields.some(f => f.group === name)) {
        for (const [key, kind] of types.get(type) ?? []) {
          // Three guards the last workgroup of compute(count) with a u32 uniform.
          if (kind === "u32" || kind === "i32") integer.set(name + "_" + key, kind);
          else if (!/^(?:f32|vec[234]<f32>)$/.test(kind)) throw new Unsupported(`tslCompute uniform ${key} is ${kind}, expected float or float vector`);
        }
        return "";
      }
      throw new Unsupported(`tslCompute can't bind ${name} as ${type}`);
    });
  for (const name of Object.keys(buffers)) source = word(source, name + "\\.value", name);
  for (const { group, field } of fields) {
    const id = group + "_" + field;
    const read = `u_${id}()`;
    const cast = integer.get(id);
    source = word(source, group + "\\." + field, cast ? `${cast}(${read})` : read);
  }
  return { version: node.version, values, integer, shader: { wgsl: source, buffers, images } };
}

const compiled = new WeakMap<ComputeNodeLike, ReturnType<typeof lower>>();

/** Props for <Compute>. Give a computeKernel its dispatch grid here, or use a graph's own dispatch size. */
export function tslCompute(node: ComputeNodeLike, grid?: number[]) {
  if (!node?.isComputeNode) throw new Unsupported("tslCompute expects a Three compute node");
  let c = compiled.get(node);
  if (!c || c.version !== node.version) compiled.set(node, c = lower(node));
  const values = valuesOf(c.values, standIn());
  const uniforms: Record<string, number | number[]> = {};
  for (const { group, field } of c.values.fields) {
    const id = group + "_" + field;
    const value = values[group][field];
    if (c.integer.has(id) && (typeof value !== "number" || Math.fround(value) !== value)) {
      throw new Unsupported(`tslCompute cannot represent ${id} exactly in a float slot`);
    }
    uniforms[id] = value;
  }
  return { ...c.shader, uniforms, workgroups: workgroupsOf(node, grid) };
}
