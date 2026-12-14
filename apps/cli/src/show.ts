// `raea show`: what a session shows the person goes to the raea app, as an item they can use, not to Preview (Shane
// 11-09: "when using raea and raea app is installed new edits new sheets or examples or questions are pulled up in the
// raea app and not preview. we should see them as interactive too. the whole point of raea is interactive artifacts and
// things and recording them after making an answer"). The app's host makes the item (apps/app host/show.ts): stills a
// look (several, a storyboard), a video a watch, a sound a listen, a NAME.script.ts or .md a read, a .tsx an interactive
// artifact (or, when it's one of the project's compositions, that composition open in its editor), a question an ask.
// It lands quietly: the page finds it and says so in a notice, the window left where the person is (Shane 11-10: "any
// time you make an update to the feed it takes me out of the thing im currently doing"); --open brings the window up on
// it (raea://item/...). Several questions are one item, each question and each choice able to carry a preview to play or read
// while answering (Shane 11-10: "all in one feed item rather than a bunch of them"). What the person sends on it comes
// back as lines in the session's inbox (~/.raea/inbox/<inbox>.jsonl). Without the app on this Mac, the files open in
// the Mac's own viewer and it says so. A render that still holds an error isn't shown (held.ts, SG15).
import { askWith } from "./held";
import { say } from "../../../zoo/prompts.ts";

type Ask = (op: string, args: Record<string, unknown>) => any;

/** where a note and each of its asks stand, least settled first: apps/direction's Standing::words(), as raea help says them */
const STATES = ["to restate", "to check", "failing", "to sign", "passing", "signed"].join(", ");

/** show's usage: its line in raea help (zoo/prompts/cli.md, cli.show) */
export const SHOW_USAGE = say("cli.show", { states: STATES });

const WITH_VALUE = new Set(["--group", "--choose", "--recommend", "--despite", "--label", "--detail", "--labels", "--title", "--ask", "--project", "--replaces", "--as", "--role", "--inbox", "--question", "--choice", "--preview", "--on", "--working", "--done", "--note", "--sub", "--status", "--states", "--sign", "--clip", "--render"]);
const FLAGS = new Set(["--open", "--fyi", "--playable"]);

/** The harness an agent runs in, named as the feed shows it, from the program that started this command (native.ts
 *  walks up its parents): any harness, not only the ones that mark their shells. */
/** Whether a path is absolute: POSIX's /..., and Windows' C:\... (or C:/...), \\server\share\... and \... Until 0.1.8
 *  only a POSIX one was, so on Windows `raea show C:\...\cut.mp4` named a file under the cwd (#169). Here, not node:path:
 *  index.ts runs in the app's own shell too, with no Node. */
export const absolute = (f: string) => /^(?:[\\/]|[A-Za-z]:[\\/])/.test(f);

/** `f` from `cwd`: itself when it's absolute */
export const fromCwd = (cwd: string, f: string) => (absolute(f) ? f : `${cwd.replace(/[\\/]$/, "")}/${f}`);

export const HARNESSES: [RegExp, string][] = [
  [/^claude$/, "Claude Code"], [/^codex/, "Codex"], [/^gemini$/, "Gemini"], [/^kimi$/, "Kimi"], [/^opencode$/, "OpenCode"],
  [/^goose$/, "Goose"], [/^cursor-agent$/, "Cursor"], [/^amp$/, "Amp"], [/^qwen$/, "Qwen Code"], [/^crush$/, "Crush"], [/^aider$/, "Aider"],
];

/** The session's name and inbox, from its harness when it doesn't say: its shell's marks, else the harness that started
 *  this command (`parent`, any harness), one inbox per session so its answers find it. */
export function posterOf(env: Record<string, string | undefined>, as?: string, role?: string, inbox?: string, cwd = "", parent?: { name: string; pid: number }) {
  const marked = env.CLAUDECODE ? "Claude Code" : env.CODEX_SANDBOX || env.CODEX_HOME || env.CODEX_THREAD_ID ? "Codex" : env.GEMINI_CLI ? "Gemini" : env.OPENCODE ? "OpenCode" : undefined;
  const name = as?.trim() || marked || parent?.name || env.RAEA_AGENT || "An agent";
  const session = env.CLAUDE_CODE_SESSION_ID || env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.RAEA_SESSION || (parent ? `p${parent.pid}` : hash(cwd));
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";
  return { name, ...(role?.trim() ? { role: role.trim() } : {}), inbox: inbox?.trim() || `${slug}-${session.replace(/[^\w.-]/g, "").slice(0, 8)}` };
}

const hash = (s: string) => {
  let h = 5381;
  for (const c of s) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};

const marking = (args: string[]) => args.includes("--working") || args.includes("--done");

export function parseShow(args: string[], cwd: string) {
  const one = (name: string) => {
    const i = args.lastIndexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const many = (name: string) => args.flatMap((a, i) => (a === name && args[i + 1] !== undefined ? [args[i + 1]] : []));
  const choices = many("--choice");
  const unknown = args.find((a, i) => a.startsWith("--") && !WITH_VALUE.has(a) && !FLAGS.has(a) && !WITH_VALUE.has(args[i - 1] ?? ""));
  if (unknown) throw new Error(say("err.cli.show.no_here", { unknown, show_usage: SHOW_USAGE }));
  const abs = (f: string) => fromCwd(cwd, f);
  // --despite takes two: the check, then why
  const isFile = (a: string, i: number) => !a.startsWith("--") && !WITH_VALUE.has(args[i - 1] ?? "") && args[i - 2] !== "--despite";
  const files = args.filter(isFile).map(abs);
  // the groups in order: each --group "Title: what it is" holds the files after it, up to the next --group
  const groups: { title: string; says?: string; files: string[] }[] = [];
  args.forEach((a, i) => {
    if (a === "--group" && args[i + 1] !== undefined) {
      const [title, ...rest] = args[i + 1].split(":");
      if (!title.trim()) throw new Error(say("err.cli.show.group_title_then_what_after", { group: String(args[i + 1]), show_usage: SHOW_USAGE }));
      groups.push({ title: title.trim(), ...(rest.join(":").trim() ? { says: rest.join(":").trim() } : {}), files: [] });
    } else if (groups.length && isFile(a, i)) groups.at(-1)!.files.push(abs(a));
  });
  const empty = groups.find((g) => !g.files.length);
  if (empty) throw new Error(say("err.cli.show.group_has_no_files_put", { title: String(empty.title), show_usage: SHOW_USAGE }));
  // the options to choose from (apps/dashboard/docs/home.feature HM5): each --choose "Label" holds the files after it
  const options: { label: string; files: string[]; recommended?: true }[] = [];
  args.forEach((a, i) => {
    if (a === "--choose" && args[i + 1] !== undefined) options.push({ label: args[i + 1].trim(), files: [] });
    else if (a === "--group" && options.length) throw new Error(say("err.cli.show.choose_group_dont_mix", { show_usage: SHOW_USAGE }));
    else if (options.length && isFile(a, i)) options.at(-1)!.files.push(abs(a));
  });
  if (options.length) {
    if (options.length < 2 || options.length > 6) throw new Error(say("err.cli.show.choose_gives_2_6_options", { show_usage: SHOW_USAGE }));
    const bare = options.find((o) => !o.label || !o.files.length);
    if (bare) throw new Error(bare.label ? say("err.cli.show.option_has_no_files", { label: bare.label, show_usage: SHOW_USAGE }) : say("err.cli.show.option_needs_name", { label: String(bare.label), show_usage: SHOW_USAGE }));
    if (files.length !== options.flatMap((o) => o.files).length) throw new Error(say("err.cli.show.choose_every_file_goes_after", { show_usage: SHOW_USAGE }));
    if (args.includes("--question") || args.includes("--fyi")) throw new Error(say("err.cli.show.choose_own_question_no_question", { show_usage: SHOW_USAGE }));
  }
  const recommend = one("--recommend");
  if (recommend !== undefined) {
    const n = Number(recommend);
    if (!options.length || !Number.isInteger(n) || n < 1 || n > options.length) throw new Error(say("err.cli.show.recommend_n_names_one_choose", { to: String(options.length ? ` to ${options.length}` : ""), show_usage: SHOW_USAGE }));
    options[n - 1].recommended = true;
  }
  const despite = args.flatMap((a, i) => {
    if (a !== "--despite") return [];
    const [check, why] = [args[i + 1], args[i + 2]];
    if (!check || !why || check.startsWith("--") || why.startsWith("--")) throw new Error(say("err.cli.show.despite_takes_check_why_goes", { show_usage: SHOW_USAGE }));
    return [{ check, why }];
  });
  // the questions in order: each --question starts one and its --choice's follow; a --preview after a --choice is that
  // choice's, after the --question (before any choice) the question's own
  const asked: { ask: string; choices: { label: string; preview?: string }[]; preview?: string }[] = [];
  // the labels in order (docs/callouts.feature CO2b): each --label a place and its tag, a --detail its paragraph
  const labels: { place: string; text: string; detail?: string }[] = [];
  for (let i = 0; i < args.length; i++) {
    const v = args[i + 1];
    if (args[i] === "--label" && v !== undefined) {
      const m = /^\s*(\S+)\s+(\S[\s\S]*)$/.exec(v);
      if (!m) throw new Error(say("err.cli.show.label_place_then_tag_label", { v, show_usage: SHOW_USAGE }));
      labels.push({ place: m[1], text: m[2].trim() });
    } else if (args[i] === "--detail" && v !== undefined) {
      const l = labels.at(-1);
      if (!l) throw new Error(say("err.cli.show.detail_goes_after_label_whose", { show_usage: SHOW_USAGE }));
      if (l.detail !== undefined) throw new Error(say("err.cli.show.one_detail_label", { text: String(l.text), show_usage: SHOW_USAGE }));
      l.detail = v;
    } else if (args[i] === "--question" && v !== undefined) asked.push({ ask: v, choices: [] });
    else if (args[i] === "--choice" && v !== undefined) asked.at(-1)?.choices.push({ label: v });
    else if (args[i] === "--preview" && v !== undefined) {
      const q = asked.at(-1);
      if (!q) throw new Error(say("err.cli.show.preview_goes_after_question_choice", { show_usage: SHOW_USAGE }));
      const at = q.choices.at(-1) ?? q;
      if (at.preview) throw new Error("label" in at ? say("err.cli.show.one_preview_choice", { label: at.label, show_usage: SHOW_USAGE }) : say("err.cli.show.one_preview_question", { ask: q.ask, show_usage: SHOW_USAGE }));
      at.preview = abs(v);
    }
  }
  if (args.includes("--choice") && args.indexOf("--choice") < args.indexOf("--question")) throw new Error(say("err.cli.show.choice_goes_after_question", { show_usage: SHOW_USAGE }));
  // several questions, or any preview: one item with them all (host/show.ts questions); else the one question as before
  const questions = asked.length > 1 || asked.some((q) => q.preview || q.choices.some((c) => c.preview)) ? asked : undefined;
  if ((labels.length || args.includes("--labels")) && (!files.length || questions || asked.length)) throw new Error(say("err.cli.show.labels_go_files_you_show", { show_usage: SHOW_USAGE }));
  if (labels.length && args.includes("--labels")) throw new Error(say("err.cli.show.label_labels_not_both", { show_usage: SHOW_USAGE }));
  if (questions && files.length) throw new Error(say("err.cli.show.several_questions_previews_each_file", { show_usage: SHOW_USAGE }));
  if (args.includes("--fyi") && (asked.length || marking(args))) throw new Error(say("err.cli.show.fyi_shows_files_only_looked", { show_usage: SHOW_USAGE }));
  return { groups, options, fyi: args.includes("--fyi"), labels, labelsFile: one("--labels"), files, despite, choices, questions, open: args.includes("--open"), playable: args.includes("--playable"), title: one("--title"), ask: one("--ask"), asks: many("--ask"), project: one("--project"), replaces: one("--replaces"), question: questions ? undefined : one("--question"), as: one("--as"), role: one("--role"), inbox: one("--inbox"), on: one("--on"), working: many("--working"), done: many("--done"), note: one("--note"), sub: one("--sub"), status: one("--status"), states: one("--states")?.split(",").map((s) => s.trim()).filter(Boolean), sign: one("--sign"), clip: one("--clip"), render: one("--render") };
}

/** A --labels file's labels, as feed_post takes them: a list, or { "labels": [...] } (raea media sheet's OUT.labels.json). */
export function labelsIn(text: string, name: string): unknown[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error(say("err.cli.show.labels_isnt_json", { name, said: String((e as Error).message) }));
  }
  const list = Array.isArray(json) ? json : (json as { labels?: unknown } | null)?.labels;
  if (!Array.isArray(list)) throw new Error(say("err.cli.show.labels_list_labels_labels_each", { name }));
  return list;
}

/** `listed`: the --labels file's labels, read by the caller (labelsIn), which has the files. */
export function showVerb(ask: Ask, args: string[], cwd: string, env: Record<string, string | undefined>, listed?: unknown[]): string {
  if (!args.length || args[0] === "--help") return SHOW_USAGE;
  const a = parseShow(args, cwd);
  const parent = (): { name: string; pid: number } | undefined => {
    try {
      return ask("harness", {});
    } catch {
      return undefined; // a shell without the native raea: the show below says so
    }
  };
  const by = posterOf(env, a.as, a.role, a.inbox, cwd, a.as && a.inbox ? undefined : parent());
  // the person's edit comments as tasks (docs/review.feature R3): marked working or done on their item, or done by
  // the version shown with --replaces; a working mark carries the asks the agent read the comments as (DR5), for the
  // person to correct
  // where a note stands (DR6): its badge and each ask's, and a clip under one of its asks for the person to sign
  const noted = a.status !== undefined || a.states !== undefined || a.sign !== undefined;
  if (noted && !a.working.length) throw new Error(say("err.cli.show.status_states_sign_go_working", { show_usage: SHOW_USAGE }));
  if (a.sign !== undefined && (a.working.length !== 1 || a.done.length || !a.clip || !a.render)) throw new Error(say("err.cli.show.sign_n_shows_one_comment", { show_usage: SHOW_USAGE }));
  if ((a.clip || a.render) && a.sign === undefined) throw new Error(say("err.cli.show.clip_render_go_sign_n", { show_usage: SHOW_USAGE }));
  if (a.states && a.asks.length && a.states.length !== a.asks.length) throw new Error(say("err.cli.show.states_says_one_state_each", { asks: String(a.asks.length), states: String(a.states.length), show_usage: SHOW_USAGE }));
  const sign = a.sign === undefined ? undefined : { ask: Number(a.sign), clip: fromCwd(cwd, a.clip!), render: a.render };
  const mark = (item: string, comments: string[], state: "working" | "done", version?: string) =>
    ask("task", { item, comments, state, by, sub: a.sub, note: state === "done" ? a.note : undefined, asks: state === "working" && a.asks.length ? a.asks : undefined, version, ...(state === "working" ? { status: a.status, states: a.states, sign } : {}) }) as { item: string; comments: string[] };
  const said = (m: { item: string; comments: string[] }, state: string) => `Marked ${m.comments.join(", ")} ${state} on ${m.item}: the person sees ${a.sub ? `${by.name} · ${a.sub}` : by.name} ${state === "working" ? "on them" : "finished them"}${state === "working" && a.status ? `; it reads "${a.status}"${a.states?.length ? ` (its asks: ${a.states.join(", ")})` : ""}` : ""}.`;
  if (!a.files.length && !a.question && !a.questions && (a.working.length || a.done.length)) {
    const item = a.on ?? a.replaces;
    if (!item) throw new Error(say("err.cli.show.which_item_comments_are_item", { show_usage: SHOW_USAGE }));
    if (sign) {
      const m = mark(item, a.working, "working");
      return `Shown ask ${sign.ask}'s clip on ${m.comments[0]} of ${m.item} for the person to sign (render ${String(sign.render).slice(0, 12)}…): their sign comes to the inbox, and raea notes take keeps it.\n`;
    }
    const out = [...(a.working.length ? [said(mark(item, a.working, "working"), "working")] : []), ...(a.done.length ? [said(mark(item, a.done, "done"), "done")] : [])];
    return `${out.join("\n")}\n`;
  }
  if (a.working.length) throw new Error(say("err.cli.show.working_marks_comments_without_showing", { show_usage: SHOW_USAGE }));
  if (a.done.length && !a.replaces) throw new Error(say("err.cli.show.done_files_settles_comments_item", { show_usage: SHOW_USAGE }));
  if (a.labelsFile !== undefined && !listed) throw new Error(say("err.cli.show.labels_labels_werent_read", { labels_file: String(a.labelsFile) }));
  const labels = a.labels.length ? a.labels : listed;
  // --playable: the game's preview exported (raea playable --networks preview) and that page shown (integrations/playable/specs/playables.feature PA16)
  if (a.playable) {
    if (a.files.length !== 1 || !/\.tsx$/.test(a.files[0]) || a.question || a.questions) throw new Error(say("err.cli.show.playable_shows_one_game", { show_usage: SHOW_USAGE }));
    a.files = [(ask("playable", { file: a.files[0], cwd }) as { page: string }).page];
    a.title ??= a.files[0].replace(/^.*[\\/]/, "").replace(/-preview\.html$/, "").replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  }
  const r = ask("show", { ...(labels?.length ? { labels } : {}), ...(a.fyi ? { intent: "fyi" } : a.options.length ? { intent: "choose", options: a.options } : {}), ...(a.groups.length ? { groups: a.groups } : {}), files: a.files, despite: a.despite, title: a.title, ask: askWith(a.ask, a.despite), question: a.question, choices: a.choices, questions: a.questions, open: a.open, project: a.project, replaces: a.replaces, cwd, by }) as
    | { opened: string[] }
    | { kind: "item" | "composition"; id: string; type: string; title: string; project: string; workspace: string; inbox: string; brought?: boolean };
  if ("opened" in r) return `The raea app isn't on this Mac, so ${r.opened.length === 1 ? "it opened" : `${r.opened.length} files opened`} in the Mac's own viewer: nothing was posted and nothing comes back. Install raea (raea.io) to show work as items the person can answer.\n`;
  const home = env.HOME ?? "";
  const inbox = home && r.inbox.startsWith(home) ? `~${r.inbox.slice(home.length)}` : r.inbox;
  if (r.kind === "composition")
    return r.brought
      ? `Opened ${r.title} in the raea app's composition editor (project ${r.project}, ${r.workspace}): the person plays it and changes it there, and their changes save into its file.\n`
      : `Offered ${r.title} in the raea app (project ${r.project}, ${r.workspace}): a notice opens it in the composition editor when the person is ready; --open brings the window up on it now.\n`;
  // the version is posted by now: a marking the host refuses is said with it, not thrown over it
  const settle = (item: string) => {
    try {
      return said(mark(item, a.done, "done", r.id), "done");
    } catch (e) {
      return `Not marked done: ${(e as Error).message.replace(/^raea show: /, "")} (mark them with raea show --on ${item} --done ID).`;
    }
  };
  const settled = a.done.length && a.replaces ? [settle(a.replaces)] : [];
  return [
    r.brought
      ? `Shown in the raea app: "${r.title}" (${r.type}, item ${r.id}, project ${r.project} in ${r.workspace}); the window is on it.`
      : `Posted in the raea app: "${r.title}" (${r.type}, item ${r.id}, project ${r.project} in ${r.workspace}), with a notice; the window stayed where the person is.`,
    ...settled,
    a.options.length
      ? `They pick one of ${a.options.length}: {"kind":"answer","choice":"<the option's name>"} comes to ${inbox}. Follow it (tail -n0 -F ${inbox}, or your harness's monitor) and carry on with their pick.`
      : a.fyi
      ? `Only to look at: when they've seen it, {"kind":"seen"} comes to ${inbox}; nothing to wait for.`
      : `What the person sends on it (notes, edits, picks, answers, results) comes to ${inbox}, one JSON line each. Follow it (tail -n0 -F ${inbox}, or your harness's monitor) and answer each; a next version is raea show --replaces ${r.id} FILE.`,
    "",
  ].join("\n");
}
