// tools/bench/dual's fixtures: both paths' modules, uniforms and vertices for each material of trace-materials.ts,
// written to the folder given (docs/r3f.feature R3F28).
//   bun test/dual-fixtures.ts OUT      then  cargo run --release -p raea-tool-bench-dual -- OUT blob tiled
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { standInImages } from "../src/input/texture";
import { MATERIALS, buffers, drawn, modules } from "./trace-materials";

standInImages();
const out = process.argv[2];
if (!out) throw new Error("usage: bun test/dual-fixtures.ts OUT");
mkdirSync(out, { recursive: true });
for (const [name, make] of Object.entries(MATERIALS)) {
  const d = drawn(await make());
  const m = modules(d.wgsl!);
  const b = buffers(d.wgsl!, d.values, d.geometry);
  const files: [string, string | Buffer][] = [
    ["prepass.wgsl", m.prepass], ["surface.wgsl", m.surface], ["raster.vert.wgsl", m.vert], ["raster.frag.wgsl", m.frag], ["stride", String(m.stride)],
    ["slots.bin", Buffer.from(b.slots.buffer)], ["src.bin", Buffer.from(b.src.buffer)],
  ];
  for (const [ext, data] of files) writeFileSync(join(out, `${name}.${ext}`), data);
  console.log(`${name}: ${files.length} files, stride ${m.stride}`);
}
