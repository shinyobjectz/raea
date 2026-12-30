// Models, whoever has them. Each source says the same four things: what it has, what one would cost, make it, and how it's
// going. What a model takes is said in the same words for all of them, so what's asked for is the same line whoever makes it.
import { basename } from "./path.ts";
import { Refused } from "./edit/project.ts";
import { type Known, MAKERS, type Maker } from "./keys.ts";
import { outside } from "./outside.ts";

export type Kind = "image" | "video" | "audio";
/** What a file is there for. A model may have parts of its own besides, by its own names: a mask, a middle picture. */
export type Role = "first" | "last" | "picture" | "film" | "sound" | (string & {});
export type One = {
  by: Maker;
  /** as its source has it, and by the name that's the same at each */
  id: string;
  name: string;
  makes?: Kind;
  price?: string;
  shapes?: string[];
  seconds?: string;
  sizes?: string[];
  /** what it goes by: what its source calls that, and how many it takes, where that's said */
  takes: Record<string, { as: string; most: number }>;
  needs: Role[];
  /** what else can be set */
  set?: string[];
  /** how a prompt says which picture: "@Image" where it's @Image1, and in plain words where nothing's said */
  calls?: string;
  /** its own description, for whoever asks it */
  is: any;
};
export type Asked = {
  prompt: string;
  kind: Kind;
  files: { role: Role; at: string }[];
  seconds?: number;
  shape?: string;
  size?: string;
  set?: Record<string, unknown>;
  /** the same again is the same one, and isn't paid for twice, where the source knows that */
  id: string;
};
/** One that's being made, as it's written down: enough to find it again. */
export type Going = { by: Maker; id: string; at?: string; cost?: number };
export type State =
  | { is: "making" }
  | { is: "made"; get: () => Promise<Response>; cost?: number }
  | { is: "failed"; why: string };
type Source = {
  /** those like some words, or all it has of a kind */
  list: (like: string, all: boolean) => Promise<One[]>;
  /** what it's to be sent, with the files handed over */
  body: (one: One, w: Asked) => Promise<any>;
  /** in dollars, or nothing where nobody can say */
  price: (one: One, w: Asked, body: any) => Promise<number | undefined>;
  /** what's made while it's waited for comes at once */
  start: (one: One, w: Asked, body: any, usd: number) => Promise<Going | (State & { is: "made" })>;
  how: (g: Going) => Promise<State>;
  stop?: (g: Going) => Promise<unknown>;
};

/** What a source said no with, in whichever of the ways they say it. */
const why = (is: any, status: number): string => {
  const e = is?.error ?? is?.detail ?? is?.message ?? status;
  return Array.isArray(e)
    ? e.map((x) => [x.loc?.at(-1), x.msg].filter(Boolean).join(": ")).join("; ")
    : `${e?.message ?? (typeof e === "object" ? JSON.stringify(e) : e)}`;
};
/** What each source has, which is long and seldom changes. */
const lists = new Map<string, { at: number; is: Promise<any> }>();
function catalogue(by: Maker, path: string): Promise<any> {
  const key = `${process.env.RAEA_OUTSIDE ?? ""} ${by}/${path}`,
    had = lists.get(key);
  if (had && had.at > Date.now() - 600e3) return had.is;
  const is = ask(by, path);
  lists.set(key, { at: Date.now(), is });
  is.catch(() => lists.delete(key));
  return is;
}
async function ask(by: Maker, path: string, body?: object, more: RequestInit = {}): Promise<any> {
  const r = await outside(`${by}/${path}`, {
      method: body ? "POST" : "GET",
      ...(body && {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      ...more,
    }),
    is: any = await r.json().catch(() => ({}));
  if (r.ok) return is;
  // the account's empty, which nobody who works here can do anything about
  if (r.status === 402)
    throw new Refused(
      `nothing can be made at ${MAKERS[by].name} just now, its account is empty: do without, or ask`,
    );
  throw new Refused(why(is, r.status));
}
const mime = (at: string) => Bun.file(at).type.split(";")[0],
  data = async (at: string) =>
    `data:${mime(at)};base64,${Buffer.from(await Bun.file(at).arrayBuffer()).toString("base64")}`;
async function up(at: string, url: string, headers: Record<string, string>) {
  const r = await fetch(url, { method: "PUT", headers, body: Bun.file(at) });
  if (!r.ok) throw new Refused(`${basename(at)} couldn't be handed over: ${r.status}`);
}
/** Files by the name a model has for what each is, as a list where it takes several. */
const placed = (one: One, w: Asked, urls: string[], many: (as: string) => boolean) => {
  const out: Record<string, string | string[]> = {};
  w.files.forEach(({ role }, i) => {
    const { as } = one.takes[role];
    if (many(as)) out[as] = [...((out[as] as string[]) ?? []), urls[i]];
    else out[as] = urls[i];
  });
  return out;
};
const none = <T extends object>(o: T): T =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T,
  /** From the fewest to the most, however it's said. */
  span = (l?: (number | string | undefined)[]) => {
    const n = (l ?? []).map((x) => parseFloat(`${x}`)).filter((x) => x > 0);
    return n.length ? `${Math.min(...n)} to ${Math.max(...n)}` : undefined;
  };

// What a model does with what it's given is known by what it's given, so a name leaves that out: bytedance/seedance-2.6/
// flash/reference-to-video and seedance_2_6_flash_reference are both seedance-2.6-flash. What changes a film or makes it
// longer is another thing to ask for, and says so.
const TASK = /^(text|image|reference|draft)-to-(video|image|speech|audio)$/,
  MAKER = /^(fal-ai|bytedance|minimax|google|openai)$/;
/** What a model is called wherever it is. */
export function named(id: string, kind?: string): string {
  let l = id.toLowerCase().split("/");
  const fals = l[0] === "fal-ai";
  if (fals) l = l.slice(1);
  // whose it is, unless that's all the name there is: kling/v4
  if (l.length > 1 && !/^v?\d/.test(l[1]) && !TASK.test(l[1]) && (!fals || MAKER.test(l[0])))
    l = l.slice(1);
  return l
    .filter((x) => !TASK.test(x) && !(kind === "image" && x === "edit"))
    .join("-")
    .replaceAll("_", "-")
    .replace(/-(reference|i2v|t2v)$/, "")
    .replace(/(^|-)v(?=\d)/g, "$1")
    .replace(/(?<=(^|-)\d+)-(?=\d+(-|$))/g, ".")
    .replace(/\.0(?=-|$)/g, "");
}
/** The same name, however it's written: nothing's told apart by what kind it makes or by who made it. */
const plain = (name: string) =>
  named(name).replace(/video|image|gemini(?=.*banana)|minimax|elevenlabs|[^a-z0-9]/g, "");
export const same = (one: One, name: string) =>
  one.id === name || plain(one.name) === plain(name) || plain(one.id) === plain(name);

const made: Source = {
  async list(like) {
    const ROLES: Record<string, Role> = {
      start_image: "first",
      end_image: "last",
      image: "picture",
      reference_images: "picture",
      video: "film",
      audio: "sound",
    };
    const { models } = await catalogue("made", "v1/models");
    return models
      .filter((m: any) =>
        like.split(/\s+/).every((w) => plainly(`${m.kind} ${m.id} ${m.name}`).includes(plainly(w))),
      )
      .map((m: any): One => {
        const roles = [
          ...new Set([...(m.requiredMedia ?? []), ...Object.keys(m.mediaRoles ?? {})]),
        ];
        return {
          by: "made",
          id: m.id,
          name: named(m.id, m.kind),
          makes: m.kind,
          price: m.pricing?.display,
          shapes: m.aspectRatios,
          seconds: span(m.durations),
          sizes: Object.keys(m.costPerSecondByResolution ?? m.costPerResolution ?? {}),
          takes: Object.fromEntries(
            roles.map((r) => [
              ROLES[r] ?? r,
              {
                as: r,
                most:
                  m.mediaLimits?.[r] ??
                  (/\[\]$/.test(m.mediaRoles?.[r]) || typeof m.mediaRoles?.[r] === "number"
                    ? 99
                    : 1),
              },
            ]),
          ),
          needs: (m.requiredMedia ?? []).map((r: string) => ROLES[r] ?? r),
          set: m.allowedParams,
          // it says so itself, on the page of each
          calls: /^seedance/.test(m.id) ? "@Image " : undefined,
          is: m,
        };
      });
  },
  async body(one, w) {
    const hand = async (at: string) => {
      const { media, upload } = await ask("made", "v1/media", {
        content_type: mime(at),
        filename: basename(at),
      });
      await up(at, upload.url, upload.headers);
      await ask("made", `v1/media/${media.id}/confirm`, {});
      return media.id as string;
    };
    return none({
      model: one.id,
      prompt: w.prompt,
      kind: w.kind,
      aspect_ratio: w.shape,
      duration: w.seconds,
      // a picture nobody gave a size is never the half-sized one some begin with
      resolution:
        one.sizes?.find((s) => s.toLowerCase() === w.size?.toLowerCase()) ??
        w.size ??
        (one.is.defaultResolution === "0.5K" ? "1K" : undefined),
      medias: w.files.length
        ? await Promise.all(
            w.files.map(async ({ role, at }) => ({
              role: one.takes[role].as,
              value: await hand(at),
            })),
          )
        : undefined,
      params: w.set && Object.keys(w.set).length ? w.set : undefined,
    });
  },
  price: async (_one, _w, body) =>
    +(await ask("made", "v1/cost", body)).cost?.customerCostCents / 100,
  async start(_one, w, body, usd) {
    const is = await ask("made", "v1/generations", {
        ...body,
        max_cost_cents: +(usd * 100).toFixed(6),
        request_id: w.id,
      }),
      job = is.job ?? is;
    return {
      by: "made",
      id: job.id,
      cost: job.costCents === undefined ? usd : job.costCents / 100,
    };
  },
  async how({ id }) {
    const is = await ask("made", `v1/generations/${encodeURIComponent(id)}`),
      job = is.job ?? is,
      url = job.result?.assets?.[0]?.url;
    if (job.status === "succeeded" && url) return { is: "made", get: () => got(url) };
    return /^(succeeded|failed|cancell?ed)$/.test(job.status)
      ? { is: "failed", why: `${job.error?.message ?? job.error ?? job.status}` }
      : { is: "making" };
  },
  stop: ({ id }) => ask("made", `v1/generations/${encodeURIComponent(id)}/cancel`, {}),
};
const plainly = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ""),
  got = (url: string) => fetch(url, { signal: AbortSignal.timeout(180e3) });

/** What fal calls a file it takes, as what it's for. Those with no word of their own here keep fal's. */
const roleOf = (field: string, kind?: Kind): Role =>
  /^(end|last|tail)_(image|frame)/.test(field)
    ? "last"
    : /^(start|first)_(image|frame)/.test(field) || (field === "image_url" && kind === "video")
      ? "first"
      : /^((reference|input)_)?(images?)_urls?$/.test(field)
        ? "picture"
        : /^((reference|input)_)?(videos?)_urls?$/.test(field)
          ? "film"
          : /^((reference|input)_)?(audios?)_urls?$/.test(field)
            ? "sound"
            : field.replace(/_urls?$/, "");
const fal: Source = {
  async list(like, all) {
    const kinds: Record<string, string[]> = {
        image: ["text-to-image", "image-to-image"],
        video: ["text-to-video", "image-to-video"],
        audio: ["text-to-speech", "text-to-audio"],
      },
      // its descriptions are long, and it gives ten of them at once
      ways = all
        ? (kinds[like] ?? []).map((c) => ({ category: c, limit: "50" }))
        : like.includes("/")
          ? [{ endpoint_id: like, expand: "openapi-3.0" }]
          : [
              {
                q: like.replace(/(?<=\d)-(?=\d)/g, ".").replaceAll("-", " "),
                limit: "10",
                expand: "openapi-3.0",
              },
            ],
      found: any[] = [];
    for (const w of ways)
      for (let cursor = "", i = 0; i < 4; i++) {
        const q = new URLSearchParams({ status: "active", ...w, ...(cursor && { cursor }) }),
          is = await catalogue("fal", `models?${q}`).catch((e) => {
            if (like.includes("/")) return { models: [] };
            throw e;
          });
        found.push(...is.models);
        if (!is.has_more) break;
        cursor = is.next_cursor;
      }
    return found.map((m): One => {
      const { category = "", description } = m.metadata ?? {},
        makes = (
          /-to-(speech|audio)$/.test(category) ? "audio" : /-to-(image|video)$/.exec(category)?.[1]
        ) as Kind | undefined,
        all = m.openapi?.components?.schemas ?? {},
        path = Object.values<any>(m.openapi?.paths ?? {}).find((p) => p.post)?.post,
        ref = path?.requestBody?.content?.["application/json"]?.schema?.$ref?.split("/").at(-1),
        input = all[ref] ?? Object.entries<any>(all).find(([k]) => /Input$/.test(k))?.[1] ?? {},
        has = input.properties ?? {},
        of = (f: string) => ({ ...has[f], ...has[f]?.anyOf?.find((x: any) => x.type !== "null") }),
        files = Object.keys(has).filter((f) => /_urls?$/.test(f));
      return {
        by: "fal",
        id: m.endpoint_id,
        name: named(m.endpoint_id, makes),
        makes,
        shapes: (has.aspect_ratio && of("aspect_ratio").enum) ?? undefined,
        seconds: has.duration
          ? span(of("duration").enum ?? [of("duration").minimum, of("duration").maximum])
          : undefined,
        sizes: (has.resolution && of("resolution").enum) ?? undefined,
        takes: Object.fromEntries(
          files.map((f) => [
            roleOf(f, makes),
            { as: f, most: of(f).type === "array" ? (of(f).maxItems ?? 99) : 1 },
          ]),
        ),
        needs: (input.required ?? [])
          .filter((f: string) => files.includes(f))
          .map((f: string) => roleOf(f, makes)),
        set: Object.keys(has).filter(
          (f) => !files.includes(f) && !/^(prompt|text|duration|aspect_ratio|resolution)$/.test(f),
        ),
        calls: /@Image ?(?=1)/.exec(JSON.stringify(has))?.[0],
        is: { description, has, of },
      };
    });
  },
  async body(one, w) {
    const { has, of } = one.is,
      hand = async (at: string) => {
        const { upload_url, file_url } = await ask(
          "fal",
          "upload/storage/upload/initiate?storage_type=fal-cdn-v3",
          { content_type: mime(at), file_name: basename(at) },
        );
        await up(at, upload_url, { "content-type": mime(at) });
        return file_url as string;
      },
      /** as the model says it, which may be "8s" or "portrait_16_9" */
      pick = (field: string, is?: string | number) => {
        if (is === undefined) return;
        if (!has[field])
          throw new Refused(`${one.id} doesn't take a ${field.replaceAll("_", " ")}`);
        const { enum: l, type } = of(field),
          it = l?.find(
            (x: any) => `${x}`.toLowerCase().replace(/s$/, "") === `${is}`.toLowerCase(),
          );
        if (l && it === undefined)
          throw new Refused(`${one.id} takes a ${field.replaceAll("_", " ")} of ${l.join(", ")}`);
        return it ?? (type === "string" ? `${is}` : is);
      },
      SHAPES: Record<string, string> = {
        "1:1": "square_hd",
        "4:3": "landscape_4_3",
        "16:9": "landscape_16_9",
        "3:4": "portrait_4_3",
        "9:16": "portrait_16_9",
      },
      sized = !has.aspect_ratio && !!has.image_size && w.shape;
    if (sized && !SHAPES[sized])
      throw new Refused(`${one.id} takes a shape of ${Object.keys(SHAPES).join(", ")}`);
    return none({
      [has.prompt || !has.text ? "prompt" : "text"]: w.prompt,
      duration: pick("duration", w.seconds),
      ...(sized ? { image_size: SHAPES[sized] } : { aspect_ratio: pick("aspect_ratio", w.shape) }),
      resolution: pick("resolution", w.size),
      ...placed(
        one,
        w,
        await Promise.all(w.files.map((f) => hand(f.at))),
        (as) => of(as).type === "array",
      ),
      ...w.set,
    });
  },
  async price(one, _w, input) {
    const is = await ask("fal", "models/pricing/estimate?expand=account_pricing", {
        items: [{ endpoint_id: one.id, input }],
      }),
      [it] = is.items ?? [];
    if (it?.error?.errors) throw new Refused(why({ detail: it.error.errors }, 400));
    // part of a price is no price
    return it?.status === "complete" ? +(it.cost_total ?? it.cost_subtotal) : undefined;
  },
  async start(one, _w, body, usd) {
    const is = await ask("fal", `queue/${one.id}`, body);
    return {
      by: "fal",
      id: is.request_id,
      // it says where to ask after it, which isn't always where it was asked for
      at: new URL(is.response_url).pathname.slice(1),
      cost: usd,
    };
  },
  async how({ at }) {
    const { status, error } = await ask("fal", `queue/${at}/status`);
    if (error) return { is: "failed", why: why({ error }, 500) };
    if (status !== "COMPLETED") return { is: "making" };
    let is: any;
    try {
      is = await ask("fal", `queue/${at}`);
    } catch (e: any) {
      return { is: "failed", why: e.message };
    }
    const first = (x: any): string | undefined =>
        typeof x?.url === "string" ? x.url : Array.isArray(x) ? first(x[0]) : undefined,
      url = [is.video, is.videos, is.images, is.image, is.audio, ...Object.values(is)]
        .map((x) => first(x))
        .find(Boolean);
    return url
      ? { is: "made", get: () => got(url) }
      : { is: "failed", why: "it gave back no file" };
  },
  stop: ({ at }) => ask("fal", `queue/${at}/cancel`, undefined, { method: "PUT" }),
};

/** The most a film could cost at OpenRouter by its price list, whose lines are named for what they count. */
export function filmPrice(m: any, w: Pick<Asked, "seconds" | "size" | "shape" | "files" | "set">) {
  const res = (w.size ?? m.default_resolution ?? "").toLowerCase(),
    silent = w.set?.generate_audio === false,
    RES = /_(360p|480p|720p|768p|1080p|2k|4k)(_|$)/,
    seconds = w.seconds ?? Math.max(...(m.supported_durations ?? [])),
    lines = Object.entries<string>(m.pricing_skus ?? {}).map(([k, v]) => ({
      k,
      usd: +v / (k.includes("cents") ? 100 : 1),
      at: RES.exec(k)?.[1],
    }));
  if (!(seconds > 0) || lines.some(({ k }) => k.includes("megapixel"))) return;
  const counted = lines.filter(
      ({ k }) =>
        // what goes in is counted by itself, and what isn't being done isn't counted
        !/^input_|^video_input|image|minimum|continuation|with_video_input|hdr/.test(k) &&
        (silent || !k.includes("without_audio")) &&
        (!silent || !k.includes("with_audio")),
    ),
    exact = counted.filter((l) => l.at === res),
    // a line that says no size is for those that have none of their own
    rates = exact.length ? exact : counted.filter((l) => !l.at || !res);
  if (!rates.length) return;
  const [x, y] = (
      m.supported_sizes?.filter((s: string) => {
        const [a, b] = s.split("x").map(Number);
        return !res || `${Math.min(a, b)}p` === res || (res === "4k" && Math.min(a, b) >= 2000);
      }) ?? []
    )
      .map((s: string) => s.split("x").map(Number))
      .sort((a: number[], b: number[]) => b[0] * b[1] - a[0] * a[1])[0] ?? [3840, 2160],
    each = rates.map(({ k, usd }) =>
      // a token is 1024 points of a picture, 24 pictures a second: how Seedance counts them
      k.includes("token") ? (usd * x * y * 24) / 1024 : usd,
    ),
    pictures = Math.max(
      0,
      ...lines.filter(({ k }) => /image/.test(k)).map((l) => l.usd * w.files.length),
    ),
    least = lines.find(({ k }) => k.startsWith("minimum"))?.usd ?? 0;
  return Math.max(least, Math.max(...each) * seconds + pictures);
}
const LARGE: Record<string, number> = { "0.5k": 0.3, "1k": 1.1, "2k": 4.2, "4k": 17 };
/** The most a picture could cost there. One that's counted in tokens says how many only once it's made. */
export function picturePrice(lines: any[], w: Pick<Asked, "size" | "files">): number | undefined {
  const size = w.size?.toLowerCase(),
    of = (what: RegExp) => {
      const l = lines.filter((x) => what.test(x.billable)),
        exact = l.filter((x) => size && x.variant?.toLowerCase().split("_").includes(size));
      return exact.length ? exact : l;
    },
    usd = (x: any) =>
      x.unit === "token"
        ? Number.NaN
        : x.cost_usd * (x.unit === "megapixel" ? (LARGE[size ?? ""] ?? 4.2) : 1),
    out = of(/^output_image/).map(usd),
    each = w.files.length ? of(/^input_(image|reference)/).map(usd) : [],
    all = Math.max(...out) + (each.length ? Math.max(...each) * w.files.length : 0);
  return out.length && Number.isFinite(all) ? all : undefined;
}
const openrouter: Source = {
  async list(like, all) {
    const [films, pictures] = await Promise.all(
        ["videos", "images"].map((k) =>
          all && !k.startsWith(like) ? { data: [] } : catalogue("openrouter", `${k}/models`),
        ),
      ),
      fit = (m: any) =>
        all || like.split(/\s+/).every((w) => plainly(`${m.id} ${m.name}`).includes(plainly(w))),
      dollars = (n?: number) => (n ? `up to $${n.toFixed(2)}` : undefined),
      references = (m: any): number =>
        m.input_modalities?.find((i: any) => i.type === "image")?.supported_inputs?.references
          ?.max ?? 0;
    return [
      ...films.data.filter(fit).map((m: any): One => {
        const usd = filmPrice(m, { seconds: 1, files: [] });
        return {
          by: "openrouter",
          id: m.id,
          name: named(m.id),
          makes: "video",
          price: usd && `${dollars(usd)} a second`,
          shapes: m.supported_aspect_ratios,
          seconds: span(m.supported_durations),
          sizes: m.supported_resolutions,
          // film and sound it only takes from an address anybody can open, which nothing here has
          takes: {
            ...(m.supported_frame_images?.includes("first_frame") && {
              first: { as: "first_frame", most: 1 },
            }),
            ...(m.supported_frame_images?.includes("last_frame") && {
              last: { as: "last_frame", most: 1 },
            }),
            ...(references(m) && { picture: { as: "input_references", most: references(m) } }),
          },
          needs: [],
          set: ["generate_audio", "seed", ...(m.allowed_passthrough_parameters ?? [])],
          is: m,
        } as One;
      }),
      ...pictures.data.filter(fit).map((m: any): One => {
        const p = m.supported_parameters ?? {};
        return {
          by: "openrouter",
          id: m.id,
          name: named(m.id, "image"),
          makes: "image",
          shapes: p.aspect_ratio?.values,
          sizes: p.resolution?.values,
          takes: {
            ...(p.input_references?.max && {
              picture: { as: "input_references", most: p.input_references.max },
            }),
          } as One["takes"],
          needs: [],
          set: Object.keys(p).filter(
            (k) => !/^(aspect_ratio|resolution|size|input_references|n)$/.test(k),
          ),
          is: m,
        };
      }),
    ];
  },
  async body(one, w) {
    // its price is worked out here, so nothing goes by that wasn't counted
    const odd = Object.keys(w.set ?? {}).find((k) => !one.set?.includes(k));
    if (odd) throw new Refused(`${one.name} has no ${odd} to set: it has ${one.set?.join(", ")}`);
    const urls = await Promise.all(w.files.map((f) => data(f.at))),
      as = (i: number) => ({ type: "image_url", image_url: { url: urls[i] } }),
      at = w.files.map((f, i) => ({ ...f, i })),
      frames = at.filter((f) => f.role === "first" || f.role === "last"),
      rest = at.filter((f) => !frames.includes(f)),
      // the source's own ways of writing it: 4K, and not 4k
      size = one.sizes?.find((s) => s.toLowerCase() === w.size?.toLowerCase()) ?? w.size;
    return none({
      model: one.id,
      prompt: w.prompt,
      duration: w.seconds,
      aspect_ratio: w.shape,
      resolution: size,
      ...(one.makes === "image" && { n: 1 }),
      ...(frames.length && {
        frame_images: frames.map((f) => ({ ...as(f.i), frame_type: one.takes[f.role].as })),
      }),
      ...(rest.length && { input_references: rest.map((f) => as(f.i)) }),
      ...w.set,
    });
  },
  async price(one, w) {
    if (one.makes === "video") return filmPrice(one.is, w);
    const is = await ask("openrouter", `images/models/${one.id}/endpoints`),
      each = ((is.data ?? is).endpoints ?? []).map((e: any) => picturePrice(e.pricing ?? [], w));
    // whichever of them makes it, it's no more than this
    return each.length && each.every((x: any) => x !== undefined) ? Math.max(...each) : undefined;
  },
  async start(one, w, body, usd) {
    if (one.makes === "video") {
      const { id } = await ask("openrouter", "videos", body, {
        headers: { "content-type": "application/json", "idempotency-key": w.id },
      });
      return { by: "openrouter", id, cost: usd };
    }
    const is = await ask("openrouter", "images", body),
      [it] = is.data ?? [];
    if (!it?.b64_json && !it?.url)
      throw new Refused("it couldn't be made: it gave back no picture");
    return {
      is: "made",
      cost: is.usage?.cost,
      get: async () => (it.url ? got(it.url) : new Response(Buffer.from(it.b64_json, "base64"))),
    };
  },
  async how({ id }) {
    const is = await ask("openrouter", `videos/${id}`);
    if (is.status === "completed")
      return {
        is: "made",
        cost: is.usage?.cost ?? undefined,
        get: () => outside(`openrouter/videos/${id}/content?index=0`),
      };
    return /^(failed|cancelled|expired)$/.test(is.status)
      ? { is: "failed", why: why(is, is.status) }
      : { is: "making" };
  },
};

/** Whatever answers as OpenAI's does. It says what it has and not what each is for, or costs. */
const mine: Source = {
  async list(like, all) {
    const { data: l = [] } = await catalogue("mine", "models");
    return l
      .filter((m: any) => all || plainly(m.id).includes(plainly(like)))
      .map(
        (m: any): One => ({
          by: "mine",
          id: m.id,
          name: named(m.id),
          takes: {},
          needs: [],
          set: ["size", "voice"],
          is: m,
        }),
      );
  },
  async body(one, w) {
    if (w.kind === "video") throw new Refused("film can't be made at an address of your own yet");
    const [a, b] = (w.shape ?? "1:1").split(":").map(Number),
      k = 1024 / Math.max(a, b),
      // what's drawn with has to come in eights
      px = (n: number) => Math.round((n * k) / 64) * 64;
    return w.kind === "image"
      ? { model: one.id, prompt: w.prompt, n: 1, size: w.size ?? `${px(a)}x${px(b)}`, ...w.set }
      : { model: one.id, input: w.prompt, voice: "alloy", response_format: "mp3", ...w.set };
  },
  price: async () => undefined,
  async start(_one, w, body) {
    if (w.kind === "audio") {
      const r = await outside("mine/audio/speech", { method: "POST", body: JSON.stringify(body) });
      if (!r.ok) throw new Refused(why(await r.json().catch(() => ({})), r.status));
      const is = await r.arrayBuffer();
      return { is: "made", get: async () => new Response(is) };
    }
    const [it] = (await ask("mine", "images/generations", body)).data ?? [];
    if (!it?.b64_json && !it?.url)
      throw new Refused("it couldn't be made: it gave back no picture");
    return {
      is: "made",
      get: async () => (it.url ? got(it.url) : new Response(Buffer.from(it.b64_json, "base64"))),
    };
  },
  how: async () => ({ is: "failed", why: "raea was started again while it was made" }),
};
export const SOURCES: Record<Maker, Source> = { made, fal, openrouter, mine };

/** The ones this workspace has, in the order they're asked. */
export async function makers(): Promise<Known[]> {
  const r = await outside("makers");
  return r.ok ? r.json() : [];
}
/** Every model at every one of them that's like some words, or of a kind. */
export async function every(like: string): Promise<One[]> {
  const all = await makers(),
    kind = /^(image|video|audio)$/.test(like),
    went = await Promise.allSettled(all.map((m) => SOURCES[m.id].list(like, kind || !like)));
  // one that isn't answering is no reason to say nothing of the others
  if (all.length && went.every((x) => x.status === "rejected")) throw (went[0] as any).reason;
  return went.flatMap((x) => (x.status === "fulfilled" ? x.value : []));
}
/** Which part of a model a file is for: said by whoever asks, by raea's name for it or the source's, or by what it is. */
export function roleFor(one: One, said: string | undefined, at: string): Role | undefined {
  if (said) return Object.entries(one.takes).find(([r, { as }]) => [r, as].includes(said))?.[0];
  const kind = mime(at).split("/")[0],
    fit = { image: ["picture", "first"], video: ["film"], audio: ["sound"] }[kind];
  return fit?.find((r) => one.takes[r]);
}
/** A model by its name, at each that has it, in the order they're asked: all the ways it can be given something. */
export async function* having(name: string): AsyncGenerator<One[]> {
  let wrong: unknown;
  const all = await makers();
  let some = false;
  for (const { id } of all) {
    try {
      // fal has more than can be read through, so it's asked for the name
      const has = await SOURCES[id].list(id === "fal" ? name : "", id !== "fal"),
        its = has.filter((o) => o.id === name),
        l = its.length ? its : has.filter((o) => same(o, name));
      if (l.length) {
        some = true;
        yield l;
      }
    } catch (e) {
      wrong ??= e;
    }
  }
  if (!some && wrong) throw wrong;
}
