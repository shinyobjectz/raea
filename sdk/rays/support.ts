// The same visible objects and materials are inspected at rehearsal and when packing real frames.
import type * as THREE from "three/webgpu";

export type Problem = {
  node: string;
  material?: string;
  reason: string;
};
export const water = "water and anything else that draws the 3D itself";

function unsupported(m: any) {
  if (m.userData?.kids?.some((n: any) => n.el === "video")) return "footage on a 3D material";
  for (const k in m)
    if (/Node$/.test(k) && k !== "outputNode" && m[k]?.isNode)
      return `a custom shader or footage (${k})`;
  if (
    !m.isMeshStandardMaterial &&
    !m.isMeshBasicMaterial &&
    !m.isMeshLambertMaterial &&
    !m.isLineBasicMaterial
  )
    return `<${m.type}>`;
  for (const t of [m.map, m.roughnessMap ?? m.metalnessMap, m.normalMap, m.emissiveMap]) {
    if (!t) continue;
    const data = t.image?.data;
    if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray))
      return "a texture without byte pixels";
  }
}

export function inspect(scene: THREE.Scene, report: (problem: Problem) => void) {
  const lights: any[] = [],
    meshes: any[] = [];
  scene.traverseVisible((o: any) => {
    const node = o.name || `${o.type} #${o.id}`;
    if (o.isLight) {
      if (
        !(
          o.isAmbientLight ||
          o.isHemisphereLight ||
          o.isRectAreaLight ||
          o.isDirectionalLight ||
          o.isSpotLight ||
          o.isPointLight
        )
      )
        report({ node, reason: `<${o.type}>` });
      lights.push(o);
    } else if (o.isSprite || o.isPoints) report({ node, reason: `<${o.type}>` });
    else if ((o.isMesh || o.isLine) && !o.userData.surface && !o.userData.rays) {
      const g = o.geometry,
        p = g.attributes.position;
      if (!p || !(g.index?.count ?? p.count)) return;
      if (o.isInstancedMesh && o.instanceColor)
        report({ node, reason: "instances with individual colours" });
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const reason = unsupported(m);
        if (reason) report({ node, material: m.name || m.type, reason });
      }
      meshes.push(o);
    }
  });
  return { lights, meshes };
}

export function backend(way: string | { name: string }) {
  return typeof way === "string"
    ? "WebGPU"
    : process.env.RAEA_RAYS === "software"
      ? "Vulkan (software)"
      : process.platform === "darwin"
        ? "Metal"
        : "Vulkan";
}
export function explain({ node, material, reason }: Problem) {
  return `rays can't draw ${reason} on ${node}${material ? " (" + material + ")" : ""}. ${material ? "Use a plain meshStandardMaterial, or remove rays from the film." : "Remove this object or turn off rays."} FFmpeg encodes the result and cannot draw it.`;
}
