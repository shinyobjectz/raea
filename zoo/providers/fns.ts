// The typed prompt functions from TypeScript (zoo/README.md, "Prompt functions"): a function is a folder zoo/fns/<id>/
// (prompt.md, in.schema.json, out.schema.json) and a zoo/fns.tsv row, which zoo/gen.py writes into zoo/fns.ts as a typed
// constant with its version, `id@hash`. This renders its request, asks OpenRouter through the zoo's one client, and
// reads the answer: the provider's structured output where the row says `schema`, then a lenient parse, the answer held
// to out.schema.json, and one re-ask with what's wrong. What still fails throws an FnError with the raw text: never a
// default. providers/fns.rs is the same in Rust; the request snapshots (zoo/fns/<id>/request.snap.json, written by
// gen.py) keep the three renderings identical.
//
//   import { storyExtract } from "../../../zoo/fns.ts";
//   const { out, version } = await storyExtract({ script });
import { createHash } from "node:crypto";
import { chat } from "./openrouter/openrouter.ts";

type J = Record<string, unknown>;
export type Schema = J;

/** A function as zoo/gen.py writes it: its version, its model by zoo key and the id that key sends, its templates. */
export type Fn<I, O> = {
  id: string; version: string; key: string; model: string; output: "schema" | "json" | "lines"; params: J;
  system: string; user: string; reask: string; inSchema: Schema; outSchema: Schema; example: I;
  /** never set: carries the output's type */
  out?: O;
};
export type CallOptions<O> = {
  /** another model or request fields than the row's (a bench's override): the call reports `id@hash~override` */
  model?: string; params?: J;
  /** the caller's own check of a well-shaped answer (it may render it): what it says is wrong is re-asked like a schema error */
  check?: (out: O) => string[] | Promise<string[]>;
  /** re-asks after the first answer (1); the OpenRouter key to ask with (the raea app's: the person's own), else the environment's */
  reasks?: number; title?: string; key?: string;
  /** what the model looks at beside the user message's text: OpenRouter's content parts (image_url, video_url, file,
   *  input_audio), appended after it. The function's inputs stay text and JSON; the request snapshot has none */
  attach?: J[];
  /** who answers in OpenRouter's place (raea cloud's own box agent, a person's own AI): given the request, it answers as
   *  OpenRouter's chat does ({choices: [{message: {content}}], usage?}). Name what answers in `model` (so the version
   *  says another model asked); the prompt, the schema, the check and the re-ask stay the function's */
  send?: (body: J) => Promise<any>;
  /** the fetch OpenRouter is asked with (a Worker's own, a test's stand-in) */
  fetch?: typeof fetch;
};
export type Called<O> = { out: O; version: string; model: string; raw: string; usd: number; tokensIn: number; tokensOut: number; tries: number; ms: number };

/** Why a call gave no answer: its input, an answer that isn't JSON, one off the schema, one the check refused, or one
 * cut off. It keeps the last raw text and what it spent (as fields: the raea app's host runs this under type stripping). */
export class FnError extends Error {
  declare readonly kind: "input" | "parse" | "schema" | "check" | "finish"; declare readonly version: string; declare readonly errors: string[];
  declare readonly raw: string; declare readonly out: unknown; declare readonly usd: number; declare readonly tries: number;
  constructor(kind: FnError["kind"], version: string, errors: string[], raw: string, out: unknown, usd: number, tries: number) {
    super(`${version} ${kind}: ${errors.slice(0, 5).join("; ")}${raw ? ` (answer began: ${raw.slice(0, 160)})` : ""}`);
    Object.assign(this, { kind, version, errors, raw, out, usd, tries });
  }
}

const isObj = (x: unknown): x is J => !!x && typeof x === "object" && !Array.isArray(x);

/** JSON with every object's keys sorted and no spaces: an input that isn't text, as a template holds it, and the
 * snapshots' form (zoo/gen.py and providers/fns.rs write the same). */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** A template's {{name}}s filled from the input: text as it is, anything else as canon JSON. */
export function fill(template: string, input: J): string {
  return template.replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (_, k: string) => {
    if (input[k] === undefined) throw new Error(`template names {{${k}}}, which the input lacks`);
    return typeof input[k] === "string" ? (input[k] as string) : canon(input[k]);
  });
}

/** Where a value doesn't fit a schema: the JSON Schema words gen.py lets a function use (type, enum, anyOf, properties,
 * required, additionalProperties, items, minimum, maximum). */
export function schemaErrors(x: unknown, s: Schema, at = "$"): string[] {
  if (Array.isArray(s.anyOf)) {
    // the closest alternative: one of the right type, with the fewest errors
    const tries = (s.anyOf as Schema[]).map((o) => schemaErrors(x, o, at));
    const typed = tries.filter((t) => !(t.length === 1 && t[0].startsWith(`${at}: expected `)));
    return (typed.length ? typed : tries).sort((p, q) => p.length - q.length)[0] ?? [];
  }
  const t = s.type;
  const fits = t === undefined || (t === "object" ? isObj(x) : t === "array" ? Array.isArray(x) : t === "integer" ? Number.isInteger(x) : typeof x === t);
  if (!fits) return [`${at}: expected ${t}, got ${x === null ? "null" : Array.isArray(x) ? "array" : typeof x}`];
  const out: string[] = [];
  if (Array.isArray(s.enum) && !s.enum.includes(x)) out.push(`${at}: ${JSON.stringify(x)} isn't one of ${s.enum.join(", ")}`);
  if (typeof x === "number" && typeof s.minimum === "number" && x < s.minimum) out.push(`${at}: ${x} is under ${s.minimum}`);
  if (typeof x === "number" && typeof s.maximum === "number" && x > s.maximum) out.push(`${at}: ${x} is over ${s.maximum}`);
  if (Array.isArray(x) && isObj(s.items)) x.forEach((v, i) => out.push(...schemaErrors(v, s.items as Schema, `${at}[${i}]`)));
  if (isObj(x)) {
    const props = (s.properties ?? {}) as Record<string, Schema>;
    for (const r of (s.required ?? []) as string[]) if (x[r] === undefined) out.push(`${at}: needs ${r}`);
    for (const [k, v] of Object.entries(x)) {
      if (props[k]) out.push(...schemaErrors(v, props[k], `${at}.${k}`));
      else if (isObj(s.additionalProperties)) out.push(...schemaErrors(v, s.additionalProperties, `${at}.${k}`));
      else if (s.additionalProperties === false) out.push(`${at}: ${k} isn't one of its fields`);
    }
  }
  return out;
}

const tryParse = (s: string): unknown => {
  try { return JSON.parse(s); } catch { return undefined; }
};

/** The answer's JSON, read leniently: a code fence stripped, else the outermost braces; undefined when there's none. */
export function lenient(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const whole = tryParse(t);
  if (whole !== undefined) return whole;
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  return a >= 0 && b > a ? tryParse(t.slice(a, b + 1)) : undefined;
}

/** A `lines` answer: one JSON object a line (a fence, a line that isn't an object and a trailing comma passed over), in
 * order; undefined when no line is one. A caller that streams reads each line as it comes the same way. */
export function lines(text: string): unknown[] | undefined {
  const out = text.split("\n").flatMap((l) => {
    const t = l.trim().replace(/^```(json)?|```$/g, "").replace(/,$/, "");
    const j = t.startsWith("{") ? tryParse(t) : undefined;
    return isObj(j) ? [j] : [];
  });
  return out.length ? out : undefined;
}

/** The request a call sends first (an input off in.schema.json throws before anything is sent). */
export function request<I, O>(fn: Fn<I, O>, input: I, o: { model?: string; params?: J; attach?: J[] } = {}): J {
  const errors = schemaErrors(input, fn.inSchema, "input");
  if (errors.length) throw new FnError("input", fn.version, errors, "", input, 0, 0);
  const user = fill(fn.user, input as J);
  const body: J = {
    model: o.model ?? fn.model,
    messages: [{ role: "system", content: fill(fn.system, input as J) }, { role: "user", content: o.attach?.length ? [{ type: "text", text: user }, ...o.attach] : user }],
    ...fn.params, ...o.params, usage: { include: true },
  };
  if (fn.output === "schema") {
    body.response_format = { type: "json_schema", json_schema: { name: fn.id.replace(/\W/g, "_"), strict: true, schema: fn.outSchema } };
    body.provider = { require_parameters: true };
  } else if (fn.output === "json") body.response_format = { type: "json_object" };
  return body;
}

/** The version a call reports: the function's own, or, when the caller put another model or request fields in the
 * row's place, that version with `~` and a hash of what it sent instead, so a recorded answer never names a request
 * that wasn't the one sent. */
export function versionOf<I, O>(fn: Fn<I, O>, o: { model?: string; params?: J } = {}): string {
  const model = o.model ?? fn.model, params = { ...fn.params, ...o.params };
  if (model === fn.model && canon(params) === canon(fn.params)) return fn.version;
  return `${fn.version}~${createHash("sha256").update(canon({ model, params })).digest("hex").slice(0, 8)}`;
}

/** A `send` for an asker that takes one system text and one question and answers in text (a coding agent on a box, a
 * person's own AI): the conversation so far, re-asks included, goes as the question, and the answer comes back as
 * OpenRouter's chat shape. */
export function textSender(ask: (system: string, question: string) => Promise<string>): (body: J) => Promise<any> {
  const text = (c: unknown) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (isObj(p) && typeof p.text === "string" ? p.text : "")).join("\n") : "");
  return async (body) => {
    const [system, ...rest] = body.messages as J[];
    const question = rest.map((m) => (m.role === "assistant" ? `Your answer was:\n${text(m.content)}` : text(m.content))).join("\n\n");
    return { choices: [{ message: { content: await ask(text(system.content), question) } }] };
  };
}

/** One call: the answer, held to out.schema.json (and the caller's check), with the version that asked. */
export async function call<I, O>(fn: Fn<I, O>, input: I, o: CallOptions<O> = {}): Promise<Called<O>> {
  const body = request(fn, input, o), version = versionOf(fn, o);
  const messages = body.messages as J[];
  const t0 = performance.now(), tries = 1 + (o.reasks ?? 1);
  let usd = 0, tokensIn = 0, tokensOut = 0, raw = "", out: unknown, errors: string[] = [], kind: FnError["kind"] = "parse";
  for (let n = 1; n <= tries; n++) {
    const j = o.send ? await o.send({ ...body, messages }) : await chat({ ...body, messages }, { title: o.title ?? fn.id, key: o.key, fetch: o.fetch });
    usd += j.usage?.cost ?? 0;
    tokensIn += j.usage?.prompt_tokens ?? 0;
    tokensOut += j.usage?.completion_tokens ?? 0;
    raw = j.choices?.[0]?.message?.content ?? "";
    if (j.choices?.[0]?.finish_reason === "length") throw new FnError("finish", version, [`cut off at max_tokens ${body.max_tokens}`], raw, undefined, usd, n);
    out = fn.output === "lines" ? lines(raw) : lenient(raw);
    [kind, errors] = out === undefined ? ["parse", [fn.output === "lines" ? "no line of the answer is a JSON object" : "the answer isn't one JSON object"]]
      : ["schema", schemaErrors(out, fn.output === "lines" ? { type: "array", items: fn.outSchema } : fn.outSchema)];
    if (!errors.length && o.check) [kind, errors] = ["check", await o.check(out as O)];
    if (!errors.length) return { out: out as O, version, model: body.model as string, raw, usd, tokensIn, tokensOut, tries: n, ms: performance.now() - t0 };
    messages.push({ role: "assistant", content: raw }, { role: "user", content: fill(fn.reask, { errors: errors.slice(0, 20).map((e) => `- ${e}`).join("\n") }) });
  }
  throw new FnError(kind, version, errors, raw, out, usd, tries);
}
