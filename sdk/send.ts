// What leaves a workspace: what a step sends, and word to whoever something waits for. Both are only ever a line or two
// and a link, since what's worth seeing is on the page it leads to.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "./path.ts";
import { postsTo } from "./ads.ts";
import { put } from "./apps.ts";
import { linkOf, shows } from "./edit/commands.ts";
import { standing } from "./edit/cut.ts";
import {
  answers,
  open,
  page,
  pages,
  type Project,
  projectsIn,
  readers,
  Refused,
  spacesIn,
  start,
} from "./edit/project.ts";
import { CLIENT, caption, toPost, videosOf } from "./edit/review.ts";
import { now, stage } from "./edit/steps.ts";
import { posts } from "./market.ts";
import { app, outside } from "./outside.ts";
import { about, before } from "./own.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  safe = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
type Line = { title: string; says: string; link: string };
/** A letter with a line for each thing, and where it is. */
async function mail(
  root: string,
  to: string[],
  subject: string,
  lines: Line[],
  does: string,
  reply?: string,
) {
  const { title: name } = page(join(root, "workspace.md")),
    one = ({ title, says, link }: Line) =>
      `<tr><td style="padding:20px 0;border-top:1px solid #e5e5e5"><b style="font-size:17px">${safe(title)}</b><p style="margin:6px 0 16px;color:#555;line-height:1.5;white-space:pre-line">${safe(says)}</p><a href="${safe(link)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#171717;color:#fff;text-decoration:none;font-weight:500">${safe(does)}</a></td></tr>`,
    r = await outside("mail/emails", {
      method: "POST",
      body: JSON.stringify({
        to,
        name,
        subject,
        ...(reply && { reply }),
        text: lines.map((l) => `${l.title}\n${l.says}\n${l.link}`).join("\n\n"),
        html: `<!doctype html><meta name="color-scheme" content="light"><body style="margin:0;background:#fff;font:15px -apple-system,system-ui,sans-serif;color:#171717"><table role="presentation" style="max-width:520px;margin:0 auto;padding:32px 24px;width:100%"><tr><td style="padding-bottom:20px;color:#555">${safe(name)}</td></tr>${lines.map(one).join("")}</table>`,
      }),
    });
  if (!r.ok) {
    const is: any = await r.json().catch(() => ({}));
    throw new Refused(`the email didn't go: ${is.error ?? is.message ?? r.status}`);
  }
}
const slack = (channel: string, text: string) =>
  app("run/SLACK_SEND_MESSAGE", { app: "slack", args: { channel, markdown_text: text } }).catch(
    (e) => {
      throw new Refused(
        /isn't connected/.test(e.message)
          ? "Slack isn't connected: somebody who runs the workspace connects it in Settings"
          : `Slack didn't take it: ${e.message}`,
      );
    },
  );

/** Does a step that only sends something: every place its `to` names, each once, and on to the next step. */
export async function send(dir: string, say: (what: string) => void) {
  const p = open(start(dir), dir);
  try {
    const s = stage(p),
      at = now(s),
      root = dirname(p.space);
    if (at?.by !== "send") throw new Refused("it isn't at a step that sends something");
    const by = { by: "agent" as const, who: "raea" },
      its = page(join(p.space, "space.md")),
      { title, factors: brief } = page(join(p.dir, "brief.md")),
      after = s.steps.slice(s.steps.indexOf(at) + 1).some((x) => x.by === "client"),
      videos = videosOf(p).filter((v) => v.versions.at(-1)?.there),
      yes = videos.filter((v) => v.yes),
      given = yes.length ? yes : videos,
      report = given.map((v) => v.versions.at(-1)!.file).find((f) => f.endsWith(".md")),
      here = report && join(p.dir, report);
    if (!videos.length) throw new Refused("there's nothing made to send yet");
    if (!at.to.length)
      throw new Refused(`it isn't said where "${at.title}" sends it: to: [email the client]`);
    // everything that's missing is said here, before anything goes: what comes back is how each place is sent to
    const ways = at.to.map((to): (() => Promise<Record<string, string> | void>) => {
      const [, how, whom = ""] = /^(\w+)\s*(.*)$/.exec(to) ?? [];
      if (how === "email") {
        const all = /^(the |their )?client$|^$/.test(whom) ? (its.lists.clients ?? []) : [whom];
        if (!all.length || !all.every((e) => EMAIL.test(e)))
          throw new Refused(`there's no email down for ${its.title}: add who gets it under Share`);
        const [subject, does] = after ? [`${title} is ready to watch`, "Watch"] : [title, "Open"];
        return () => mail(root, all, subject, [line], does, replyTo(root, p));
      }
      if (how === "slack") {
        const channel = whom.startsWith("#") ? whom : its.factors.slack;
        if (!channel)
          throw new Refused(`${its.title} has no Slack channel down: add it under Share`);
        return () => slack(channel, `**${title}**\n${line.says}\n${link}`);
      }
      if (how === "drive" || how === "dropbox" || how === "frame") {
        const own = whom.startsWith("https:"),
          folder = own ? whom : its.factors.folder,
          into = own || !whom ? [title] : [whom, title];
        if (!folder)
          throw new Refused(`${its.title} has no folder down to put files in: add it under Share`);
        return async () => {
          for (const v of given) {
            say(`Putting ${basename(fileOf(v))} in their folder`);
            await put(folder, had(v), basename(fileOf(v)), into);
          }
        };
      }
      if (posts(how)) {
        if (!yes.length)
          throw new Refused(
            "somebody has to approve it before it's posted, since anyone can see it",
          );
        const account = postsTo(p.space, how, whom);
        return async () => {
          const ids: Record<string, string> = {},
            files = toPost(videos);
          for (const v of given.filter((v) => files.includes(fileOf(v)))) {
            say(`Posting ${basename(fileOf(v))}`);
            const about = { app: how, account, url: had(v), title, text: caption(p) },
              { id } = await app<{ id: string }>("post", about).catch((e) => {
                throw new Refused(`it couldn't be posted: ${e.message}`);
              });
            ids[fileOf(v)] = id;
          }
          return ids;
        };
      }
      if (how === "clickup")
        return async () => {
          // a task it was started from is moved on; one that wasn't has none to move
          if (!brief.task || !whom) return;
          const args = { task_id: brief.task, status: whom };
          await app("run/CLICKUP_UPDATE_TASK", { app: "clickup", args }).catch((e) => {
            throw new Refused(`ClickUp didn't take "${whom}": ${e.message}`);
          });
        };
      throw new Refused(`raea can't send to "${to}" yet: send it yourself, then mark it as sent`);
    });
    if (!/^https:/.test(process.env.RAEA_AT ?? ""))
      throw new Refused(
        "others can't open a link to this computer: send the files yourself, then mark it as sent",
      );
    await before({ ...about(p, given), to: at.to });
    // what went before something went wrong isn't sent twice
    const log = p.log(),
      on = standing(log),
      last = log.findLast((e) => e.op === "step" && on.has(e.id))?.id ?? 0,
      went = log.flatMap((e) => (e.op === "share" && e.id > last && e.to ? [e.to] : [])),
      is = await shows(p),
      { token } = is;
    await p.edit(by, () => [is]);
    const link = linkOf(token),
      fileOf = (v: (typeof given)[number]) => v.versions.at(-1)!.file,
      had = (v: (typeof given)[number]) =>
        `${link}files/${[basename(p.space), basename(p.dir), ...fileOf(v).split("/")].map(encodeURIComponent).join("/")}`,
      n = given.length,
      line: Line = {
        title,
        link,
        says:
          here && existsSync(here)
            ? readFileSync(here, "utf8")
                .replace(/^#.*\n+/, "")
                .split(/\n\s*\n/)[0]
                .replace(/[*`]/g, "")
                .slice(0, 700)
            : after
              ? `${n === 1 ? "It’s" : `${n} videos are`} ready to watch. Comment on any moment, or approve ${n === 1 ? "it" : "them"}, on the page.`
              : `${n === 1 ? "It’s" : `All ${n} are`} finished, and there to download.`,
      };
    for (const [i, to] of at.to.entries()) {
      if (went.includes(to)) continue;
      const ids = (await ways[i]()) ?? {};
      await p.edit(by, () => [
        { op: "share", token, to, ...(Object.keys(ids).length && { posts: ids }) },
      ]);
      say(`Sent: ${to}`);
    }
    const to = s.path[s.path.indexOf(at.name) + 1] ?? "";
    await p.edit(by, () => [{ op: "step", to }]);
  } finally {
    p.close();
  }
}
/** Whoever last handed it on, for an answer to go to. */
function replyTo(root: string, p: Project) {
  const who = p.log().findLast((e) => e.op === "step" && e.by === "person")?.who;
  return pages(root, "people").find((x) => x.name === who)?.email;
}

/** Something that waits for somebody here. */
export type News = { key: string; who?: string; when?: string; line: Line; by: string[] };
export function news(
  root: string,
  failed: { space: string; project: string; id: number; when: string; says: string }[] = [],
): News[] {
  const out: News[] = [],
    at = process.env.RAEA_AT ?? "";
  for (const name of spacesIn(root)) {
    const { projects, title: whose } = projectsIn(join(root, name)),
      file = join(root, name, "raea.db");
    if (!existsSync(file)) continue;
    for (const x of projects) {
      if (x.archived) continue;
      const p = open(file, join(root, name, x.name));
      try {
        const log = p.log(),
          on = standing(log),
          s = stage(p, log),
          here = now(s),
          live = log.filter((e) => on.has(e.id)),
          step = live.findLast((e) => e.op === "step"),
          theirs =
            live.findLast((e) => e.op === "step" && e.by === "person" && !e.who.startsWith(CLIENT))
              ?.who ?? x.by,
          add = (
            what: string,
            who: string | undefined,
            says: string,
            when?: string,
            by = ["email"],
          ) =>
            out.push({
              key: `${name}/${x.name} ${what}`,
              who,
              when,
              by,
              line: {
                title: `${x.title}, ${whose}`,
                says,
                link: `${at}#/${encodeURIComponent(name)}/${encodeURIComponent(x.name)}`,
              },
            });
        // what raea did for somebody goes by their name too, and that's just what they're waiting to hear of
        const own = step?.by === "person" && step.who === here?.by;
        if (here && step && !["raea", "client", "send"].includes(here.by) && !own)
          add(
            `step ${step.id}`,
            here.by,
            here.says,
            step.when,
            here.to.length ? here.to : undefined,
          );
        // a report is for everybody here, until they've read it; whoever it waits for hears of that instead
        const made = videosOf(p)
          .flatMap((v) => v.versions.findLast((r) => r.there) ?? [])
          .findLast((r) => r.file.endsWith(".md"));
        if (made) {
          const read = readers(join(root, name), x.name);
          for (const { name: who, archived } of pages(root, "people"))
            if (
              !archived &&
              who !== here?.by &&
              !read.some((r) => r.on === made.id && r.who === who)
            )
              add(
                `read ${made.id} ${who}`,
                who,
                "There’s a new report to read.",
                log.find((e) => e.id === made.id)?.when,
              );
        }
        for (const a of s.asks)
          if (!a.answer)
            add(`ask ${a.id}`, x.by ?? theirs, a.text, log.find((e) => e.id === a.id)?.when);
        const said = live.filter((e) => e.who.startsWith(CLIENT) && e.id > (step?.id ?? 0)),
          notes = said.filter((e) => e.op === "note" && !answers(log, e.id, on).length),
          last = said.at(-1),
          kim = last?.who.slice(CLIENT.length);
        if (notes.length)
          add(
            `said ${last!.id}`,
            theirs,
            `${kim} left ${notes.length === 1 ? "a comment" : `${notes.length} comments`}: “${(notes[0] as { text: string }).text}”`,
            last!.when,
          );
        else if (step?.who.startsWith(CLIENT))
          add(`yes ${step.id}`, theirs, `${step.who.slice(CLIENT.length)} approved it.`, step.when);
        const f = failed.findLast((f) => f.space === name && f.project === x.name);
        if (f) add(`failed ${f.id}`, x.by ?? theirs, `It stopped: ${f.says}`, f.when);
      } finally {
        p.close();
      }
    }
  }
  return out;
}
const SOON = 5 * 60e3,
  DAY = 86400e3;
/** Tells whoever something has waited for a few minutes, once, and all of it together. Gives back what was told. */
export async function tell(
  root: string,
  l: News[],
  told: (key: string) => boolean,
): Promise<string[]> {
  const fresh = l.filter((n) => {
      const age = Date.now() - Date.parse(n.when ?? "");
      return age > SOON && age < DAY && !told(n.key);
    }),
    people = pages(root, "people"),
    went: string[] = [],
    { factors } = page(join(root, "workspace.md"));
  for (const who of new Set(fresh.map((n) => n.who))) {
    const its = fresh.filter((n) => n.who === who),
      them = people.find((x) => x.name === who && !x.archived),
      lines = its.filter((n) => n.by.some((b) => b.startsWith("email"))),
      loud = its.flatMap((n) =>
        n.by
          .filter((b) => b.startsWith("slack"))
          .map((b) => ({ n, to: b.slice(5).trim() || factors.slack })),
      );
    try {
      if (lines.length && them?.email && them.mail)
        await mail(
          root,
          [them.email],
          lines.length === 1 ? lines[0].line.title : `${lines.length} things are waiting for you`,
          lines.map((n) => n.line),
          "Open",
        );
      for (const { n, to } of loud)
        if (to)
          await slack(
            to,
            `**${n.line.title}**\n${them ? `${them.title}: ` : ""}${n.line.says}\n${n.line.link}`,
          );
      went.push(...its.map((n) => n.key));
    } catch (e: any) {
      console.error(`${who} wasn't told: ${e.message}`);
    }
  }
  return went;
}
