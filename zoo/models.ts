// The models raea looks at footage and listens to it with. Each is one file that's the same on every computer, fetched the first time it's
// needed, kept in ~/.cache/raea/models, and refused if it isn't exactly the file named here.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { join } from "../sdk/path.ts";
import { inflateRawSync } from "node:zlib";

const CACTUS =
  "https://huggingface.co/Cactus-Compute/cactus/resolve/d5ad8824d2f5305114f9b2eceb1e7c682b4edfc1/releases/4.2.2/wasm";
const YAMNET =
  "https://huggingface.co/zeropointnine/yamnet-onnx/resolve/ac2ca3bd45d12ec1f19f1144205ea529b4e9dedf";
const LETTERS =
  "https://huggingface.co/SajayR/omniasr-ctc-300m-forced-aligner/resolve/3bf7ccf2e5215a7ae70e3d64442732c6cbdde945";
const TINY =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models";
/** The languages TinyASR hears, some to a file of 30 to 40 MB: only the one that's spoken is fetched. */
export const PACKS: Record<string, [languages: string, hash: string]> = {
  "en-ru-uk": ["en ru uk", "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53"],
  "en-es-it-pt": ["es it pt", "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20"],
  uz: ["uz-Latn", "28593eb4d94907077162a508c3953913e25ee1ae7e1c49888812e86e4a955546"],
  fa: ["fa", "88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f"],
  "en-km": ["km", "3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590"],
  ar: ["ar", "ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3"],
  "id-ms": ["id ms", "5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac"],
  "fr-de": ["fr de", "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226"],
  zh: ["zh-Hans", "533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59"],
  "tr-az": ["tr az", "8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78"],
  "hi-mr-ur": ["hi mr ur", "e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed"],
  "pl-cs-sk": ["pl cs sk", "66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd"],
  "bg-sr-hr-bs-sl-mk": [
    "bg sr hr bs sl mk",
    "5a0818f88129b4ca15a6e5684901329a056661d9b8b8025d69ac8bb242d9d189",
  ],
  ko: ["ko", "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0"],
  vi: ["vi", "57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe"],
  "nl-sv-no-da-is-af": [
    "nl sv no-Bokmål da is af",
    "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234",
  ],
  ja: ["ja", "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7"],
  he: ["he", "dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365"],
  "kk-ky": ["kk ky", "9af0bc3bb49824d7c5e02a9f81118b19d5d8984af75479a8ab18e8e0ccc7bd12"],
  "th-lo": ["th lo", "0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8"],
  my: ["my", "d0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce"],
  "gu-bn-pa-si-or-as": [
    "gu pa si or as",
    "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d",
  ],
  "ta-te-kn-ml": [
    "ta te kn ml",
    "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853",
  ],
  "hu-fi-et": ["hu fi et", "1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353"],
  "ro-sq": ["ro sq", "3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91"],
  el: ["el", "d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361"],
  "ka-hy": ["ka hy", "28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b"],
  yue: ["yue", "8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e"],
  "lt-lv": ["lt lv", "908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991"],
  ku: ["ku-Kurmanji ku-Sorani", "142e1985f19571e75761fecd7d40d27d67f6c21090e4245cdebbb28205b08ae8"],
  "tt-ba": ["tt ba", "3417ec872ce7cd9fff0935534a01d788d05b66d5c3e1b6c84f2b46d020442052"],
  mn: ["mn", "4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295"],
  tg: ["tg", "362f72d70df36b7c7dfeb78b440165d2c3035468dcb39eed0997aa371ebe2f69"],
  tk: ["tk", "17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967"],
  am: ["am", "51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827"],
  be: ["be", "550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744"],
  bn: ["bn", "acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791"],
};
const FILES = {
  // RTMO-t (Apache-2.0): everyone in a picture and 17 joints of each
  "rtmo-t.onnx": [
    "https://download.openmmlab.com/mmpose/v1/projects/rtmo/onnx_sdk/rtmo-t_8xb32-600e_body7-416x416-f48f75cb_20231219.zip",
    "6c71dea1d9d948917f2c562d58c881e4a11d7c8ce335d2920bcaa73d75e7c898",
  ],
  // Mirage and its engine (Apache-2.0): what a picture shows and says
  "mirage.cact": [
    "https://huggingface.co/Cactus-Compute/mirage/resolve/76c1e9e53381aca8fc3843c636216c96ff220122/mirage.cact",
    "4249a0f7515272ff76b9414bec17d7e7daf84b15b66c7fb4f17fce1e66f9f237",
  ],
  "cactus.cjs": [
    `${CACTUS}/cactus.js`,
    "5c86183d227d5a4a82f7cc80079fff3d85543841c7086a357953218a4a7f0912",
  ],
  "cactus.wasm": [
    `${CACTUS}/cactus.wasm`,
    "97e7cd983709da956bd9a9baf53ca452d4c82c78a128ca04ec5676310e554b39",
  ],
  // TinyASR (Apache-2.0): the words, where there's no key for Groq. This runs it, tells when somebody talks (Silero, MIT)
  // and in which language; PACKS has the words. 7 MB
  "tinyasr.wasm": [
    "https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/web/tinyasr-relaxed.wasm",
    "02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d",
  ],
  "silero_vad.onnx.gz": [
    `${TINY}/silero_vad.onnx.gz`,
    "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
  ],
  "tinylid.bin.gz": [
    `${TINY}/tinylid.bin.gz`,
    "40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876",
  ],
  // Meta's Omnilingual CTC 300M (Apache-2.0): the letters in a sound, in over 1,600 languages, to find when each word is
  // said. 367 MB
  "letters.onnx": [
    `${LETTERS}/onnx/model_quantized.onnx`,
    "d71a6b19e0a5300682653028bb20552984ca96f23a0b827a641e6b88a4468716",
  ],
  "letters.json": [
    `${LETTERS}/vocab.json`,
    "13692bf30ce4491ff583b72b469a4ee7f6196d5c286136f7f7024dbbd9e44b7c",
  ],
  // CAM++ (Apache-2.0): a voice as 192 numbers, alike for the same person
  "campplus.onnx": [
    "https://huggingface.co/Luigi/campplus-zh-en-onnx/resolve/aa79cf9b8628a46ca362bf9bf7cde226a470a282/campplus_zh_en_fp32.onnx",
    "aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2",
  ],
  // Beat This, the small one (MIT): where a song's beats and bars are
  "beats.onnx": [
    "https://github.com/shinyobjectz/raea/releases/download/models-1/beat_this_small0.onnx",
    "3f650a9f36d708d575808220a2874b0b84cf402db645b7eac2d9069a53642d4b",
  ],
  // YAMNet (Apache-2.0): 521 kinds of sound, and their names
  "yamnet.onnx": [
    `${YAMNET}/yamnet.onnx`,
    "1510041dce24a2e9e84ec546807ac408ae496da6d1ed41bc3ccba649623f8e19",
  ],
  "yamnet-names.csv": [
    `${YAMNET}/yamnet_class_map.csv`,
    "cdf24d193e196d9e95912a2667051ae203e92a2ba09449218ccb40ef787c6df2",
  ],
} as const;
type Name = keyof typeof FILES | `${string}.tzf.gz`;
const known = (name: Name): readonly [url: string, hash: string] =>
  name in FILES
    ? FILES[name as keyof typeof FILES]
    : [`${TINY}/${name}`, PACKS[name.slice(0, -".tzf.gz".length)][1]];

/** Where they're kept. */
export const MODELS = process.env.RAEA_MODELS ?? join(homedir(), ".cache/raea/models");
/** Has all of them here, but for some. */
export async function models(not?: RegExp) {
  const all = [...Object.keys(FILES), ...Object.keys(PACKS).map((p) => `${p}.tzf.gz`)] as Name[];
  for (const name of all) if (!not?.test(name)) await model(name);
}
const pathOf = (name: Name) => join(MODELS, `${known(name)[1].slice(0, 12)}-${name}`);
/** For optional observations where fetching a model would hold up the work. */
export const cached = (name: Name) => existsSync(pathOf(name));
/** Where a model is, fetched if it isn't here yet. */
export async function model(name: Name): Promise<string> {
  const dir = MODELS,
    [url, hash] = known(name),
    file = pathOf(name);
  if (existsSync(file)) return file;
  // a workspace on a server can't put one here: the server is fetching it
  if (process.env.RAEA_HELD) {
    for (const from = Date.now(); !existsSync(file); await new Promise((r) => setTimeout(r, 1000)))
      if (Date.now() - from > 1_200_000) throw new Error(`${name} isn't here yet`);
    return file;
  }
  const r = await fetch(url, { signal: AbortSignal.timeout(1_200_000) });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  const mb = Math.round(+(r.headers.get("content-length") ?? 0) / 1e6);
  if (mb > 20) console.error(`fetching ${name}, ${mb} MB: only this first time`);
  const got = Buffer.from(await r.arrayBuffer());
  if (createHash("sha256").update(got).digest("hex") !== hash)
    throw new Error(`${url} isn't the file it was`);
  mkdirSync(dir, { recursive: true });
  const part = `${file}.${process.pid}`;
  writeFileSync(part, url.endsWith(".zip") ? unzip(got, ".onnx") : got);
  renameSync(part, file);
  return file;
}
let engine: any;
/** A model ready to run, the same way on every computer. */
export async function session(name: keyof typeof FILES): Promise<any> {
  const file = await model(name);
  engine ??= await import("onnxruntime-web").then((m: any) => {
    const ort = m.default ?? m;
    ort.env.wasm.numThreads = Math.min(8, Math.ceil(availableParallelism() / 2));
    ort.env.logLevel = "error";
    return ort;
  });
  return engine.InferenceSession.create(readFileSync(file), { logSeverityLevel: 3 });
}
/** Numbers for a model, once there's a session. */
export const tensor = (data: Float32Array | Int32Array | BigInt64Array, shape: number[]) =>
  new engine.Tensor(
    data instanceof Float32Array ? "float32" : data instanceof Int32Array ? "int32" : "int64",
    data,
    shape,
  );
function unzip(b: Buffer, ending: string) {
  for (let i = b.readUInt32LE(b.length - 6); b.readUInt32LE(i) === 0x02014b50; ) {
    const size = b.readUInt32LE(i + 20),
      n = b.readUInt16LE(i + 28),
      at = b.readUInt32LE(i + 42),
      from = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    if (b.toString("utf8", i + 46, i + 46 + n).endsWith(ending))
      return b.readUInt16LE(i + 10)
        ? inflateRawSync(b.subarray(from, from + size))
        : b.subarray(from, from + size);
    i += 46 + n + b.readUInt16LE(i + 30) + b.readUInt16LE(i + 32);
  }
  throw new Error(`there's no ${ending} in it`);
}
