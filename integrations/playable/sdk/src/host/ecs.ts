// raea/ecs's world in a playable (integrations/playable/specs/playables.feature PA12): Bevy's own ECS (engine/runtime/ecs, built to ecs.wasm by
// integrations/playable/sdk/ecs/build.sh), which the export carries as __raeaEcsWasm for a game that makes a World. The entry
// imports this before the game, so a World made as the game's module loads is already Bevy's. Calls go through
// __raeaEcs as raea's V8 sends them through __raea_call (sdk/app native.ts ecsCall); a page where the module can't be
// made keeps raea/ecs's TypeScript tables, which behave the same.

type Exports = {
  memory: WebAssembly.Memory;
  raea_alloc(len: number): number;
  raea_free(p: number, len: number): void;
  /** where the answer is: its address in the high 32 bits, its length in the low */
  raea_call(np: number, nl: number, ap: number, al: number): bigint;
};

/** What ran, for tools/check.ts: the calls the world answered */
export type EcsStats = { calls: number; bytes: number };

const g = globalThis as { __raeaEcsWasm?: string; __raeaEcs?: (name: string, json: string) => string; __raeaEcsStats?: EcsStats; __raea_call?: unknown };

if (g.__raeaEcsWasm && typeof g.__raea_call !== "function") {
  try {
    const s = atob(g.__raeaEcsWasm);
    const bin = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bin[i] = s.charCodeAt(i);
    // synchronous, as raea/ecs's calls are: WebKit compiles a module of any size on the page's thread
    const x = new WebAssembly.Instance(new WebAssembly.Module(bin), {}).exports as unknown as Exports;
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const stats: EcsStats = (g.__raeaEcsStats = { calls: 0, bytes: bin.length });
    const put = (text: string): [number, number] => {
      const b = enc.encode(text);
      const p = x.raea_alloc(b.length);
      new Uint8Array(x.memory.buffer, p, b.length).set(b);
      return [p, b.length];
    };
    g.__raeaEcs = (name, json) => {
      const [np, nl] = put(name);
      const [ap, al] = put(json);
      const at = x.raea_call(np, nl, ap, al);
      x.raea_free(np, nl);
      x.raea_free(ap, al);
      const out = dec.decode(new Uint8Array(x.memory.buffer, Number(at >> 32n), Number(at & 0xffffffffn)));
      stats.calls++;
      if (out[0] !== "o") throw new Error(`${name}: ${out.slice(1)}`);
      return out.slice(1);
    };
  } catch (e) {
    console.warn("raea playable: Bevy's world didn't load, so raea/ecs keeps its TypeScript tables", e);
  }
}
delete g.__raeaEcsWasm;
