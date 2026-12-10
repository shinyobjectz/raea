// A TSL material compiled a second time, for a tracer (renderer plan R2, ~/.claude/plans/renderer-one-path.md): the
// same WGSL three's builder writes for the raster path (tsl.ts, tsl-lit.ts) made into two compute-side modules, so one
// material draws the same in both:
//   the pre-pass   `trace_prepass`, a compute kernel: three_vertex run once a vertex (the material's positionNode
//                  included), its world position and varyings written to a buffer. The BVH is built over those
//                  positions, so a displaced mesh is traced where it's drawn.
//   the surface    `fn trace_surface(hit: TraceHit) -> ThreeSurface`: the hit triangle's three vertices' varyings
//                  interpolated by its barycentrics (a world-space triangle's barycentrics are exactly the
//                  rasterizer's perspective-correct ones) and handed to the material's own three_surface.
// Three rewrites make fragment code legal in compute, where there are no pixel quads:
//   textureSample(t, s, uv)  -> textureSampleLevel(t, s, uv, trace_lod): the level from the hit (a ray cone's
//                               footprint), not the quad's derivatives
//   dpdx / dpdy / fwidth(e)  -> (e) * 0.0: no screen-space change (three uses them for geometric specular AA)
//   the camera               the tracer binds three_view() and three_projection() as identity, so three's view-space
//                            values are world-space and the vertex's clip position is its world position
// A lit material's surface (tsl-lit.ts) is what the tracer shades: base colour and opacity, normal and roughness,
// emission and metalness, world position. Only a lit material has one; an unlit one (its own fragmentNode) isn't traced
// as a surface.

/** one varying of the material's ThreeVaryings, in declaration order */
export interface Varying {
  name: string;
  type: string;
  flat: boolean;
  /** the vec4 slot it's packed into */
  slot: number;
}

/** the material's two trace modules, and how its varyings are packed (vec4 slots a vertex) */
export interface TraceModules {
  prepass: string;
  surface: string;
  varyings: Varying[];
  stride: number;
}

const WIDTH: Record<string, number> = { "f32": 1, "vec2<f32>": 2, "vec3<f32>": 3, "vec4<f32>": 4, "u32": 1, "i32": 1 };

/** the ThreeVaryings struct's fields (the clip position left out: the pre-pass writes it as the world position) */
export function varyingsOf(wgsl: string): Varying[] {
  const m = wgsl.match(/struct\s+ThreeVaryings\s*\{([\s\S]*?)\};/);
  if (!m) throw new Error("trace: no ThreeVaryings struct in the material's WGSL");
  const out: Varying[] = [];
  for (const line of m[1].split(",")) {
    if (/@builtin/.test(line)) continue;
    const f = line.match(/([^:]*?)(\w+)\s*:\s*([\w<>]+)\s*$/s);
    if (!f) continue;
    const type = f[3];
    if (!(type in WIDTH)) throw new Error(`trace: varying ${f[2]} is a ${type}, which the trace pack doesn't carry`);
    out.push({ name: f[2], type, flat: /flat/.test(f[1]), slot: out.length });
  }
  return out;
}

/** the index of the parenthesis closing the one at `open` */
function closing(s: string, open: number): number {
  let d = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") d++;
    else if (s[i] === ")" && --d === 0) return i;
  }
  throw new Error("trace: unbalanced parentheses in the material's WGSL");
}

/** fragment WGSL made legal in a compute shader (the header's three rewrites) */
export function computeSafe(wgsl: string): string {
  let s = wgsl;
  // textureSample( ... ) -> textureSampleLevel( ..., trace_lod ), inner calls first so nested samples rewrite too
  for (;;) {
    const at = s.search(/\btextureSample\s*\(/);
    if (at < 0) break;
    const open = s.indexOf("(", at);
    const close = closing(s, open);
    s = s.slice(0, at) + "textureSampleLevel" + s.slice(open, close) + ", trace_lod" + s.slice(close);
  }
  for (const d of ["dpdx", "dpdy", "dpdxFine", "dpdyFine", "dpdxCoarse", "dpdyCoarse", "fwidth", "fwidthFine", "fwidthCoarse"]) {
    for (;;) {
      const at = s.search(new RegExp(`\\b${d}\\s*\\(`));
      if (at < 0) break;
      const open = s.indexOf("(", at);
      const close = closing(s, open);
      s = s.slice(0, at) + "((" + s.slice(open + 1, close) + ") * 0.0)" + s.slice(close + 1);
    }
  }
  if (/\btextureSample(Bias|Compare)\s*\(/.test(s)) throw new Error("trace: textureSampleBias/Compare have no compute form; the material can't be traced yet");
  return s;
}

function pack(v: Varying, src: string): string {
  const w = WIDTH[v.type];
  const f = v.type === "u32" || v.type === "i32" ? `bitcast<f32>(${src})` : src;
  return w === 4 ? f : w === 3 ? `vec4<f32>(${f}, 0.0)` : w === 2 ? `vec4<f32>(${f}, 0.0, 0.0)` : `vec4<f32>(${f}, 0.0, 0.0, 0.0)`;
}

function unpack(v: Varying, src: string): string {
  const w = WIDTH[v.type];
  if (v.type === "u32" || v.type === "i32") return `bitcast<${v.type}>(${src}.x)`;
  return w === 4 ? src : w === 3 ? `${src}.xyz` : w === 2 ? `${src}.xy` : `${src}.x`;
}

/**
 * The trace modules of a lit material's raster WGSL. Both expect the tracer's prelude in front (the three-shader
 * contract's uniform, texture, sampler and three_ accessors with view and projection identity, `trace_vertex(i) ->
 * ThreeVertex`, `trace_vertex_count()`, and the `trace_out` (prepass) or `trace_varyings` (surface) storage buffer of
 * vec4s, `stride` a vertex after the world position's one).
 */
export function traceOf(vertex: string, fragment: string): TraceModules {
  if (!/fn three_surface\s*\(/.test(fragment)) throw new Error("trace: only a lit material (three_surface) is traced as a surface");
  const varyings = varyingsOf(fragment);
  const stride = 1 + varyings.length;
  const writes = varyings.map((v) => `\ttrace_out[base + ${1 + v.slot}u] = ${pack(v, `o.${v.name}`)};`).join("\n");
  const prepass = `${vertex}

@compute @workgroup_size(64)
fn trace_prepass(@builtin(global_invocation_id) id: vec3<u32>) {
\tlet i = id.x;
\tif (i >= trace_vertex_count()) { return; }
\tlet src = trace_vertex(i);
\tvar o = three_vertex(src);
\t// the instance, as the engine's vertex entry sets it for the raster path
\to.three_instance = src.instance;
\tlet base = i * ${stride}u;
\t// view and projection are identity in the trace compile, so the clip position is the world position
\ttrace_out[base] = vec4<f32>(o.clip.xyz / o.clip.w, 1.0);
${writes}
}
`;
  const lerp = varyings
    .map((v) => {
      const at = (k: string) => unpack(v, `trace_varyings[${k} * ${stride}u + ${1 + v.slot}u]`);
      return v.flat ? `\tv.${v.name} = ${at("hit.tri.x")};` : `\tv.${v.name} = ${at("hit.tri.x")} * hit.bary.x + ${at("hit.tri.y")} * hit.bary.y + ${at("hit.tri.z")} * hit.bary.z;`;
    })
    .join("\n");
  const surface = `struct TraceHit {
\t// the triangle's three vertex indices, whether the ray met its front (1) or back (0; a u32, so hits can live in a
\t// storage buffer), the hit's barycentrics (summing to 1), and the texture level its footprint asks for
\ttri: vec3<u32>,
\tfront: u32,
\tbary: vec3<f32>,
\tlod: f32,
};
var<private> trace_lod : f32;
${computeSafe(fragment)}

fn trace_surface(hit: TraceHit) -> ThreeSurface {
\ttrace_lod = hit.lod;
\tvar v : ThreeVaryings;
${lerp}
\tv.clip = vec4<f32>(0.0);
\treturn three_surface(v, hit.front != 0u);
}
`;
  return { prepass, surface, varyings, stride };
}
