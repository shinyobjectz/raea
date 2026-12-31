// Ideate: an idea talked through until it's a brief. The page holds the talk and the brief, and sends both with each thing
// that's said, so nothing is kept here, and what somebody changed by hand is what's read. A quick model answers in a
// sentence or two and writes the brief with a few tools, and skills/raea/ideate.md is all it's told. When it's out loud
// the page talks to Cartesia itself, by a pass that's good for a minute: Ink says when somebody has finished, Sonic speaks.
import { readFileSync, statSync } from "node:fs";
import { join } from "./path.ts";
import { ANYTHING, chosen, type Draft, filled, lacks, rewritten, wordsOf } from "./edit/form.ts";
import { known } from "./edit/learned.ts";
import { found, identity, learned, pages, projectsIn, Refused, whose } from "./edit/project.ts";
import { flow, type Product } from "./edit/steps.ts";
import { purse } from "./identity.ts";
import type { App } from "./market.ts";
import { app, has, outside } from "./outside.ts";

/** The quickest to a first word that also use their tools well. The second is for when the first is down. */
const BRAINS = ["z-ai/glm-5.3-flash", "google/gemini-3.5-flash-lite"],
  VOICE = {
    version: "2026-08-14",
    hears: "ink-2",
    speaks: "sonic-3.6",
    voice: "86faee7e-bf54-4293-bd90-076138544609",
  },
  /** dollars for a second of listening, and for a letter that's spoken */
  PRICE = { second: (3 * 65) / 1e6, letter: 65 / 1e6 },
  /** how much of the talk it's reminded of, since the brief has the rest, and how often it may go on in one turn */
  TURNS = 40,
  ROUNDS = 4;

type Call = { id: string; type: "function"; function: { name: string; arguments: string } };
/** The talk, as the model has it. */
export type Turn = {
  role: "user" | "assistant" | "tool";
  content: string;
  tool_calls?: Call[];
  tool_call_id?: string;
};
export type Asked = {
  said: string;
  turns: Turn[];
  brief: Draft;
  /** whether it's spoken, and how many seconds were listened to for this */
  aloud?: boolean;
  heard?: number;
};
export type Need = { what: "app" | "files" | "workflow"; why: string; app?: App };
/** What it does, as it does it. */
export type Told = {
  say?: string;
  write?: Partial<Pick<Draft, "title" | "parts">>;
  offer?: string[];
  pick?: Pick<Draft, "product" | "said">;
  suggest?: Need;
  ready?: boolean;
  /** what this added to the talk, at the end */
  turns?: Turn[];
  wrong?: string;
};
export type Ears = typeof VOICE & { token: string };
type At = { root: string; space: string; who: string; connected: Pick<App, "id" | "name">[] };

const told = () => {
  const [words, rest] = readFileSync(
      new URL("../skills/raea/ideate.md", import.meta.url),
      "utf8",
    ).split("# Tools\n```json\n"),
    [tools, answers] = rest.split("\n```\n"),
    lines = Object.fromEntries([...answers.matchAll(/^(\w+): (.+)$/gm)].map(([, k, v]) => [k, v]));
  return {
    words,
    tools: (JSON.parse(tools) as object[]).map((f) => ({ type: "function", function: f })),
    say: (name: string, it = "") => lines[name].replace(/\{\w+\}/, () => it),
  };
};
/** A product as somebody would describe it, with what its form asks. */
const offered = (x: Product) =>
  [
    `- ${x.name}: ${x.title}. ${x.makes}`,
    ...(x.form.length ? x.form : ANYTHING).slice(1).map((q) => {
      const kind = [q.of.join(" | ") || q.kind, q.needed && "needed"].filter(Boolean).join(", ");
      return `  - "${q.name}", ${kind}${q.says ? `: ${q.says}` : ""}`;
    }),
  ].join("\n");

/** Answers one thing that was said, a piece at a time. */
export function ideate(at: At, asked: Asked): Response {
  if (!has("brain")) throw new Refused("Ideate isn’t set up here yet");
  const money = purse(at.root, at.space),
    stop = new AbortController();
  // what was heard is paid for already, whether or not it can be answered
  money.pay("ideate", (asked.heard ?? 0) * PRICE.second);
  money.check();
  return new Response(
    new ReadableStream({
      async start(c) {
        const tell = (x: Told) => {
          if (!stop.signal.aborted) c.enqueue(`data: ${JSON.stringify(x)}\n\n`);
        };
        try {
          await answer(at, asked, tell, (usd) => money.pay("ideate", usd), stop.signal);
        } catch (e) {
          if (stop.signal.aborted) return;
          console.error(e);
          tell({ wrong: "It lost its train of thought. Try that again." });
        }
        if (!stop.signal.aborted) c.close();
      },
      cancel: () => stop.abort(),
    }),
    { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } },
  );
}
async function answer(
  { root, space, who, connected }: At,
  { said, turns, brief, aloud }: Asked,
  tell: (x: Told) => void,
  pay: (usd: number) => void,
  signal: AbortSignal,
) {
  const { words, tools, say } = told(),
    dir = join(root, space),
    is = projectsIn(dir),
    brand = brief.identity ?? whose(is),
    them = brand && identity(root, brand),
    products = flow(root).products.filter((x) => !x.archived),
    wrote = (name: string) => statSync(join(dir, name, "brief.md")).mtimeMs,
    knows: Record<string, string | undefined> = {
      person: pages(root, "people").find((p) => p.name === who)?.title ?? who,
      title: is.title,
      space: is.text,
      who: them && `${them.title}\n${them.about}\n${found(root, them.name)}`.trim(),
      products: products.map(offered).join("\n"),
      before: is.projects
        .sort((a, b) => wrote(b.name) - wrote(a.name))
        .slice(0, 20)
        .map((x) => `- ${x.title}: ${x.text.replace(/\s+/g, " ").slice(0, 400)}`)
        .join("\n"),
      learned: known(learned(dir)).join("\n"),
      apps: connected.map((a) => a.name).join(", "),
    },
    before = turns.slice(-TURNS),
    // what was said is never cut off from what it did about it
    whole = Math.max(
      0,
      before.findIndex((t) => t.role === "user"),
    ),
    form = (name?: string) => {
      const f = products.find((x) => x.name === name)?.form;
      return f?.length ? f : ANYTHING;
    },
    lack = (d: Draft) => lacks(form(d.product), filled(form(d.product), d))?.name,
    { links, product, said: answers } = brief,
    now = [
      say("now", new Date().toISOString().slice(0, 10)),
      `# ${brief.title}\n${wordsOf(brief) || say("nothing")}`,
      JSON.stringify({ product, answers, ...chosen(brief.files), links }),
      ...(product && lack(brief) ? [say("needs", lack(brief))] : []),
      say("said"),
      said,
    ].join("\n\n"),
    fresh: Turn[] = [{ role: "user", content: said }],
    asks = [
      {
        role: "system",
        content: words.replace(/\{(\w+)\}/g, (_, k) => knows[k] || say("nothing")),
      },
      ...before.slice(whole),
      { role: "user", content: now },
    ];
  let draft = brief,
    usd = 0;
  /** What each tool does. It gives back what's wrong, if the model has to hear of it. */
  const does: Record<string, (a: any) => string | undefined | Promise<string | undefined>> = {
    write({ title, parts = [], ready }) {
      draft = rewritten(draft, { title, parts });
      const missing = ready && lack(draft);
      tell({ write: { title, parts }, ready: !!ready && !missing });
      return missing ? say("lacks", missing) : undefined;
    },
    offer({ choices = [] }) {
      tell({ offer: choices.slice(0, 4).map(String) });
      return undefined;
    },
    pick({ product: name = "none", answers = [] }) {
      const x = products.find((p) => [p.name, p.title].includes(name));
      if (!x && name !== "none") return say("product", name);
      draft = { ...draft, product: x?.name };
      const given = (answers as { question: string; answer: string }[]).flatMap((a) => {
        const q = form(draft.product)
            .slice(1)
            .find((q) => a.question.startsWith(q.name) && !["files", "briefs"].includes(q.kind)),
          to = q?.kind === "one" ? q.of.find((o) => o === a.answer) : a.answer;
        return q && to ? [[q.name, to]] : [];
      });
      draft.said = { ...draft.said, ...Object.fromEntries(given) };
      tell({ pick: { product: draft.product, said: draft.said } });
      return undefined;
    },
    async suggest({ what, app: name = "", why = "" }) {
      if (what !== "app") return void tell({ suggest: { what, why } });
      const named = (a: Pick<App, "id" | "name">) =>
        [a.id, a.name].some((n) => n.toLowerCase() === name.toLowerCase());
      if (connected.some(named)) return say("connected", name);
      const x = has("apps") && (await app<App[]>("catalogue")).find(named);
      if (!x || x.soon) return say("app", name);
      return void tell({ suggest: { what, why, app: x } });
    },
  };
  try {
    for (let round = 0; round < ROUNDS; round++) {
      const spoke = () => fresh.some((t) => t.role === "assistant" && t.content.trim());
      let apart = spoke() ? " " : "";
      const is = await think([...asks, ...fresh.slice(1)], tools, signal, (piece) => {
        if (aloud) usd += piece.length * PRICE.letter;
        // what it says after it has done something is a sentence of its own
        tell({ say: apart + piece });
        apart = "";
      });
      usd += is.usd;
      fresh.push({
        role: "assistant",
        content: is.text,
        ...(is.calls.length && { tool_calls: is.calls }),
      });
      // it goes on if it hasn't said anything yet, or if something it did can't be
      let on = !spoke() && is.calls.length > 0;
      // what it is comes before what's written of it, as their names do
      const inOrder = is.calls.toSorted((a, b) => (a.function.name < b.function.name ? -1 : 1));
      for (const { id, function: f } of inOrder) {
        const wrong = Object.hasOwn(does, f.name)
          ? await does[f.name](JSON.parse(f.arguments || "{}"))
          : say("unknown", f.name);
        // it sometimes says it will write, and doesn't
        const bare = f === inOrder.at(-1)!.function && !wordsOf(draft) && say("bare");
        fresh.push({ role: "tool", tool_call_id: id, content: wrong || bare || say("done") });
        on ||= !!(wrong || bare);
      }
      if (!on) break;
    }
  } finally {
    pay(usd);
  }
  tell({ turns: fresh });
}
/** One answer of the model: its words as they come, then what it does and what it cost. */
async function think(
  messages: object[],
  tools: object[],
  signal: AbortSignal,
  say: (piece: string) => void,
) {
  const r = await outside("brain/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      models: BRAINS,
      messages,
      tools,
      stream: true,
      reasoning: { effort: "minimal" },
      usage: { include: true },
      provider: { sort: "latency" },
    }),
    signal,
  });
  if (!r.ok) throw new Error(`the model answered ${r.status}: ${await r.text()}`);
  const calls: Call[] = [];
  let text = "",
    usd = 0,
    left = "";
  const pieces = r.body!.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>;
  for await (const d of pieces) {
    const lines = (left + d).split("\n");
    left = lines.pop()!;
    for (const l of lines) {
      if (!l.startsWith("data: {")) continue;
      const is = JSON.parse(l.slice(6));
      if (is.error) throw new Error(is.error.message);
      usd += is.usage?.cost ?? 0;
      const { content, tool_calls = [] } = is.choices?.[0]?.delta ?? {};
      if (content) {
        text += content;
        say(content);
      }
      for (const { index, id, function: f } of tool_calls) {
        calls[index] ??= { id, type: "function", function: { name: "", arguments: "" } };
        calls[index].function.name += f?.name ?? "";
        calls[index].function.arguments += f?.arguments ?? "";
      }
    }
  }
  return { text, usd, calls: calls.filter(Boolean) };
}

/** What the page needs to be heard and to speak, or the count of how long it listened. */
export async function voice(
  { root, space }: At,
  { heard }: { heard?: number },
): Promise<Ears | null> {
  const money = purse(root, space);
  if (heard !== undefined) {
    money.pay("ideate", heard * PRICE.second);
    return null;
  }
  if (!has("voice")) throw new Refused("The voice isn’t set up here");
  money.check();
  const r = await outside("voice/access-token", {
    method: "POST",
    headers: { "cartesia-version": VOICE.version },
    body: JSON.stringify({ grants: { stt: true, tts: true }, expires_in: 60 }),
  });
  if (r.status === 402) throw new Refused(((await r.json()) as { error: string }).error);
  if (!r.ok) throw new Refused("The voice can’t be had right now");
  return { ...VOICE, token: ((await r.json()) as { token: string }).token };
}
