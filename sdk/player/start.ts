// The first thing in the frame. What the engine needs may not be here (WebGPU, say), and the page should hear why.
import { tell } from "./seams/files";

// the engine asks this of Node
Object.assign(globalThis, { process: { env: {}, platform: "browser", on() {} } });
import("./engine").catch((e) => tell("cannot", { why: `${e.message}` }));
