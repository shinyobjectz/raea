// Takumi as WebAssembly, by the names its native build has.
import init, { Renderer } from "@takumi-rs/wasm";
import { read } from "./files";

await init({ module_or_path: await read("player:takumi.wasm", 0) });
export { Renderer };
