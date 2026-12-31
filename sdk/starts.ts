// How work comes in when nobody here asks for it: workflow/starts/NAME.md. It says what to start, `product` and `space`, and
// one thing that starts it: `every: Monday 09:00`, `from: [clickup LINK, Ready]`, `from: [slack, #briefs]`, any other
// connected app (`from: [airtable]`, with what to look for in `look`), or `link`, the
// end of an address where somebody fills in the product's form, or another app sends it. What's written under it goes in
// every brief. The apps are asked every few minutes, since that works on any computer, with nothing to set up in them.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "./path.ts";
import { isLink, reaches } from "./apps.ts";
import { ANYTHING, brief, type Filled, folder, lacks } from "./edit/form.ts";
import { follow, links, projectsIn, Refused, written } from "./edit/project.ts";
import { flow } from "./edit/steps.ts";
import { app } from "./outside.ts";

export type Start = {
  name: string;
  title: string;
  text: string;
  product?: string;
  space: string;
  /** whoever hears of it when raea has a question */
  by?: string;
  every?: string;
  /** whose clock that's by */
  zone?: string;
  from?: string[];
  /** what's looked for in an app, in somebody's words */
  look?: string;
  /** whether raea has worked out how to look for it */
  known?: boolean;
  link?: string;
  /** it's not in use */
  archived?: boolean;
};
/** How to look for something in an app, worked out once by an agent and then done by raea as often as it likes, for nothing:
 *  the app's own tool, what it's given, where the list is in what it answers, and which part of each thing is what. */
export type Plan = {
  tool: string;
  args?: object;
  list: string;
  key: string;
  name: string;
  text: string | string[];
  url?: string;
  due?: string;
  /** only the ones where this part is this */
  where?: Record<string, string>;
};
const planOf = (root: string, name: string) => join(root, "workflow", "starts", `${name}.json`);
export const starts = (root: string): Start[] =>
  written(join(root, "workflow"), "starts").map(
    ({ name, title, text, factors, lists, by, archived }) => ({
      name,
      title,
      text,
      product: factors.product,
      space: factors.space ?? "",
      by,
      every: factors.every,
      zone: factors.zone,
      from: lists.from,
      look: factors.look,
      known: existsSync(planOf(root, name)),
      link: factors.link,
      archived,
    }),
  );

/** What's asked for a product, or for something that's none of them. */
const formOf = (root: string, name?: string) => {
  const form = flow(root).products.find((x) => x.name === name)?.form;
  return form?.length ? form : ANYTHING;
};
/** When something's due, as a day. */
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Makes a project of what was asked for, and says what it's called. */
export function begin(
  root: string,
  space: string,
  f: Filled,
  more: Record<string, string | undefined>,
  strict = true,
): string {
  if (f.product && !flow(root).products.some((x) => x.name === f.product))
    throw new Refused(`there's no product ${f.product}`);
  const form = formOf(root, f.product),
    missing = strict && lacks(form, f);
  if (missing) throw new Refused(`It needs an answer first: ${missing.name}`);
  const { title, text } = brief(form, f, more),
    had = projectsIn(join(root, space)).projects.map((p) => p.name),
    first = folder(title) || "project";
  let name = first;
  for (let i = 2; had.includes(name) || existsSync(join(root, space, name)); i++)
    name = `${first}-${i}`;
  // the space watches them from now on, so what's found about them is there for the next one too
  follow(
    join(root, space),
    form.filter((q) => q.kind === "accounts").flatMap((q) => links(f.said[q.name] ?? "")),
  );
  mkdirSync(join(root, space, name), { recursive: true });
  writeFileSync(join(root, space, name, "brief.md"), text);
  return name;
}

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** The last time it should have started, by its own clock: 2027-01-04 09:00. Every Monday, day, weekday, or month's first. */
export function last(every: string, zone?: string, at = Date.now()): string {
  const m = /^(\w+) (\d\d?):(\d\d)$/.exec(every.trim().toLowerCase()),
    on = m?.[1] ?? "";
  if (!m || +m[2] > 23 || +m[3] > 59 || ![...DAYS, "day", "weekday", "month"].includes(on))
    throw new Refused(`"${every}" isn't a time: every: Monday 09:00, or day, weekday, month`);
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    throw new Refused(`there's no time zone ${zone}: America/New_York`);
  }
  const [today, now] = clock.format(at).split(" "),
    time = `${m[2].padStart(2, "0")}:${m[3]}`,
    from = Date.parse(`${today}T00:00Z`);
  for (let back = 0; ; back++) {
    const d = new Date(from - back * 86400e3),
      week = d.getUTCDay(),
      fits =
        on === "day" ||
        (on === "weekday"
          ? week % 6 !== 0
          : on === "month"
            ? d.getUTCDate() === 1
            : DAYS[week] === on);
    if (fits && (back || time <= now)) return `${day(+d)} ${time}`;
  }
}

/** Something another app has that work could start from. */
type Found = { key: string; name: string; text: string; url?: string; task?: string; due?: string };
/** Everything there is now, where it's said to look. */
export async function found(root: string, s: Start): Promise<Found[]> {
  const from = s.from ?? [],
    [which = "", what = ""] = from,
    [name, ...rest] = which.split(" "),
    link = rest.join(" ");
  if (name === "clickup") {
    const list = /\/li\/(\d+)/.exec(link)?.[1];
    if (!list || !what)
      throw new Refused("it needs a ClickUp list's link and a status: from: [clickup LINK, Ready]");
    const { tasks = [] } = await app<{ tasks: any[] }>("run/CLICKUP_GET_TASKS", {
      app: "clickup",
      args: {
        list_id: list,
        order_by: "updated",
        subtasks: true,
        include_markdown_description: true,
      },
    });
    return tasks
      .filter((t) => t.status?.status?.toLowerCase() === what.toLowerCase())
      .map((t) => ({
        key: t.id,
        task: t.id,
        name: t.name,
        text: t.markdown_description || t.text_content || t.description || t.name,
        url: t.url,
        due: t.due_date ? day(+t.due_date) : undefined,
      }));
  }
  if (name === "slack") {
    const query = what.replace(/^#/, ""),
      { channels = [] } = await app<{ channels: any[] }>("run/SLACK_FIND_CHANNELS", {
        app: "slack",
        args: { query, exact_match: true },
      });
    if (!query || !channels[0]) throw new Refused(`Slack has no channel ${what}`);
    const { messages = [] } = await app<{ messages: any[] }>(
      "run/SLACK_FETCH_CONVERSATION_HISTORY",
      {
        app: "slack",
        args: { channel: channels[0].id, limit: 50 },
      },
    );
    return messages
      .filter((m) => m.text?.trim() && !m.bot_id && (!m.subtype || m.subtype === "file_share"))
      .map((m) => ({
        key: m.ts,
        name: "",
        // Slack writes a link as <https://…|its words>
        text: m.text.replace(/<(https?:[^|>]+)(?:\|[^>]*)?>/g, "$1"),
      }))
      .reverse();
  }
  const file = planOf(root, s.name);
  if (!existsSync(file)) throw new Refused("raea hasn't worked out how to look for that yet");
  const plan: Plan = JSON.parse(readFileSync(file, "utf8")),
    of = (x: any, path: string) => path.split(".").reduce((o, k) => (k ? o?.[k] : o), x),
    say = (x: any, path?: string) => {
      const v = path === undefined ? "" : (of(x, path) ?? "");
      return typeof v === "object" ? JSON.stringify(v) : `${v}`;
    },
    all = of(
      await app(`run/${plan.tool}`, { app: name, args: plan.args ?? {}, may: "read" }),
      plan.list,
    );
  if (!Array.isArray(all))
    throw new Refused(`what ${name} answers has changed: say again what to look for`);
  return all
    .filter((x) =>
      Object.entries(plan.where ?? {}).every(
        ([k, v]) => say(x, k).toLowerCase() === `${v}`.toLowerCase(),
      ),
    )
    .flatMap((x) => {
      const due = Date.parse(say(x, plan.due)),
        key = say(x, plan.key);
      return key
        ? [
            {
              key,
              name: say(x, plan.name),
              text: [plan.text]
                .flat()
                .map((t) => say(x, t))
                .filter(Boolean)
                .join("\n\n"),
              url: say(x, plan.url) || undefined,
              due: due ? day(due) : undefined,
            },
          ]
        : [];
    });
}
/** What was found, as the answers to a product's form: the first question has the words, and what's linked is footage. */
export function filled(root: string, s: Start, f: Omit<Found, "key">): Filled {
  const form = formOf(root, s.product),
    due = form.find((q) => q.kind === "date" && /^due/i.test(q.name));
  return {
    product: s.product,
    name: f.name,
    said: {
      [form[0].name]: [f.text.trim(), s.text, f.url && `It came from ${f.url}.`]
        .filter(Boolean)
        .join("\n\n"),
      ...(due && f.due && { [due.name]: f.due }),
    },
    links: form.some((q) => q.kind === "files")
      ? [...new Set(f.text.match(/https:\/\/[^\s<>)\]"]+/g) ?? [])].filter(reaches)
      : [],
  };
}
/** What another app sent to a start's own address: a form's answers by their questions' names, or whatever it has. */
export function sent(root: string, s: Start, body: Record<string, unknown>): Filled {
  const form = formOf(root, s.product),
    all = Object.entries(body).flatMap(([k, v]) =>
      ["string", "number"].includes(typeof v) && `${v}`.trim() ? [[k, `${v}`.trim()] as const] : [],
    ),
    get = (...names: string[]) =>
      all.find(([k]) => names.some((n) => n.toLowerCase() === k.toLowerCase()))?.[1],
    known = form.map((q) => q.name.toLowerCase()),
    main = get(form[0].name, "text", "brief", "description"),
    others = all.filter(
      ([k]) =>
        ![...known, "text", "brief", "description", "name", "title"].includes(k.toLowerCase()),
    ),
    f = filled(root, s, {
      name: get("name", "title") ?? "",
      text: [main ?? get("name", "title"), ...others.map(([k, v]) => `${k}: ${v}`)]
        .filter(Boolean)
        .join("\n\n"),
    });
  for (const q of form.slice(1)) {
    const a = get(q.name);
    if (!a) continue;
    if (q.kind === "files")
      f.links = [...new Set([...(f.links ?? []), ...a.split(/[\s,]+/).filter(isLink)])];
    else f.said[q.name] = a;
  }
  return f;
}
/** The question whoever filled a form in still has to answer. */
export const missing = (root: string, f: Filled) => lacks(formOf(root, f.product), f)?.name;
/** What's wrong with one, before it's waited for. */
export function wrong(root: string, s: Start): string | undefined {
  if (!s.space || !existsSync(join(root, s.space, "space.md")))
    return "It isn’t said which space it’s for.";
  if (s.product && !flow(root).products.some((p) => p.name === s.product && !p.archived))
    return "What it starts isn’t offered any more.";
  if (s.from && !/^(clickup|slack)\b/.test(s.from[0]) && !s.known)
    return s.look
      ? "raea hasn’t worked out how to look for that yet."
      : "It isn’t said what to look for.";
  if (!s.every && !s.from && !s.link) return "It isn’t said what starts it.";
  try {
    if (s.every) last(s.every, s.zone);
  } catch (e: any) {
    return e.message;
  }
}
