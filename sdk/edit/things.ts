// Works beside the rest of raea: looks at one picture at a time with Mirage and answers with what's in it.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import { ffmpegNow } from "../ffmpeg.ts";

const { path, width, height, files } = workerData,
  m = await createRequire(import.meta.url)(files.engine)({ wasmBinary: readFileSync(files.wasm) });
const w = readFileSync(files.model),
  p = m._malloc(w.length);
m.HEAPU8.set(w, p);
const said = () => new Error(m.UTF8ToString(m._cactus_last_error()));
if (m._cactus_load(p, BigInt(w.length)) < 0) throw said();
const cap = 1 << 18,
  out = m._malloc(cap),
  rgb = m._malloc(width * height * 3),
  options = JSON.stringify({
    sections: ["scene", "objects", "text"],
    fields: ["bbox", "score", "description"],
  });
parentPort!
  .on("message", (at: number) => {
    const stdout = ffmpegNow([
      ...["-ss", `${at}`, "-i", path, "-frames:v", "1", "-vf", `scale=${width}:${height}`],
      ..."-f rawvideo -pix_fmt rgb24 -".split(" "),
    ]);
    if (stdout.length !== width * height * 3) return parentPort!.postMessage({});
    m.HEAPU8.set(stdout, rgb);
    if (
      m.ccall(
        "cactus_describe",
        "number",
        ["number", "number", "number", "string", "string", "string", "number", "number"],
        [rgb, width, height, options, "", "", out, cap],
      ) < 0
    )
      throw said();
    parentPort!.postMessage(JSON.parse(m.UTF8ToString(out)));
  })
  .postMessage("ready");
