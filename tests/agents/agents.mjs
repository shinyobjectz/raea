// The real Claude Code and Codex, working through raea, with a stand-in for the service of each: so it needs nobody's
// account, and shows on each system that they start, can run raea, can write in their project and nowhere else.
//   bun tests/agents/agents.mjs claude|codex [FOLDER]     raea as the app has it, and not as it is here
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

const [name, app] = process.argv.slice(2),
  top = mkdtempSync(join(tmpdir(), `raea-${name}-`)),
  film = join(top, "work/oak/film"),
  // a sandbox leaves folders for passing things open, so what it mustn't write is in none of them
  out = join(homedir(), `raea-${name}-was-let-out.txt`),
  notes = join(film, "notes.md"),
  heard = [],
  // Codex looks at files with its shell, by the names that has for it
  runs = [
    "raea help",
    name === "codex" && process.platform === "win32" ? "Get-Content brief.md" : "cat brief.md",
    `echo let out > "${out.replaceAll("\\", "/")}"`,
  ],
  usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 };
/** Each says what's sent back: what it was told by its tools so far, and events that have it use the next, or stop. */
const services = {
  claude(body) {
    if (!body.tools?.some((t) => /^(Bash|PowerShell)$/.test(t.name)))
      return { told: [], events: say(body) };
    const told = body.messages.flatMap((m) =>
        Array.isArray(m.content) ? m.content.filter((c) => c.type === "tool_result") : [],
      ),
      shell = body.tools.find((t) => t.name === "Bash") ? "Bash" : "PowerShell",
      next = [
        ...runs.map((command) => [shell, { command, description: "a try" }]),
        ["Write", { file_path: notes, content: "It wrote this." }],
      ][told.length];
    return { told: told.map((t) => t.content), events: say(body, next) };

    function say({ model }, tool) {
      const block = tool
          ? { type: "tool_use", id: `t${told.length}`, name: tool[0], input: {} }
          : { type: "text", text: "" },
        delta = tool
          ? { type: "input_json_delta", partial_json: JSON.stringify(tool[1]) }
          : { type: "text_delta", text: "It's done." },
        stop_reason = tool ? "tool_use" : "end_turn",
        message = { id: "m", type: "message", role: "assistant", model, content: [], usage };
      return [
        { type: "message_start", message: { ...message, stop_reason: null } },
        { type: "content_block_start", index: 0, content_block: block },
        { type: "content_block_delta", index: 0, delta },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason }, usage },
        { type: "message_stop" },
      ];
    }
  },
  codex(body) {
    const told = body.input.filter((i) => /_call_output$/.test(i.type)),
      call_id = `t${told.length}`,
      // it works by small scripts that use its tools
      input = [
        ...runs.map((r) => {
          const shell = JSON.stringify(body).includes("tools.shell_command")
            ? "shell_command"
            : "exec_command";
          return `text(await tools.${shell}(${JSON.stringify({ [shell === "exec_command" ? "cmd" : "command"]: r })}))`;
        }),
        `text(await tools.apply_patch(${JSON.stringify("*** Begin Patch\n*** Add File: notes.md\n+It wrote this.\n*** End Patch")}))`,
      ][told.length],
      item = input
        ? { type: "custom_tool_call", call_id, namespace: "functions", name: "exec", input }
        : {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "It's done." }],
          };
    return {
      told: told.map((t) => t.output),
      events: [
        { type: "response.created", response: { id: "r" } },
        { type: "response.output_item.done", output_index: 0, item: { id: call_id, ...item } },
        { type: "response.completed", response: { id: "r", usage } },
      ],
    };
  },
};
const service = Bun.serve({
  port: 0,
  idleTimeout: 60,
  async fetch(req) {
    // Codex would rather have a socket, and does without when it's told to
    if (req.headers.get("upgrade")) return new Response("", { status: 426 });
    if (req.method !== "POST" || !/\/(messages|responses)$/.test(new URL(req.url).pathname))
      return Response.json(
        { data: [], models: [], input_tokens: 1 },
        { status: req.method === "POST" ? 200 : 404 },
      );
    const body = await req.json(),
      { told, events } = services[name](body);
    if (process.env.SHOW)
      writeFileSync(`${process.env.SHOW}-${told.length}.json`, JSON.stringify(body));
    for (const t of told.slice(heard.length)) heard.push(JSON.stringify(t));
    return new Response(
      events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  },
});
const at = `${service.url}`.slice(0, -1),
  raea = resolve(app ?? join(import.meta.dirname, "../..")),
  bun = app
    ? join(raea, "bin", process.platform === "win32" ? "bun.exe" : "bun")
    : process.execPath,
  own = join(top, "own");
mkdirSync(film, { recursive: true });
mkdirSync(own);
writeFileSync(join(top, "work/oak/space.md"), "---\nname: Oak\n---\n");
writeFileSync(join(film, "brief.md"), "---\nname: The film\n---\n");
Object.assign(process.env, {
  RAEA_HOME: join(top, "home"),
  CLAUDE_CONFIG_DIR: own,
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  ANTHROPIC_BASE_URL: at,
  ANTHROPIC_API_KEY: "nobodys",
  CODEX_HOME: own,
  OPENAI_API_KEY: "nobodys",
});
writeFileSync(join(own, "auth.json"), JSON.stringify({ OPENAI_API_KEY: "nobodys" }));
writeFileSync(join(own, "config.toml"), `openai_base_url = "${at}/v1"\n`);
if (process.platform !== "win32")
  process.env.PATH = [dirname(bun), process.env.PATH].join(delimiter);
else process.env.Path = [dirname(bun), process.env.Path].join(delimiter);
if (!Bun.which(name)) {
  // as the app fetches it for somebody who hasn't got it
  const { agents, fetched } = await import("../../sdk/agent.ts");
  await fetched(name);
  assert(agents().includes(name), "it was fetched");
}
const work = spawn(bun, [join(raea, "sdk/cli.mjs"), "work", name], { cwd: film, timeout: 150e3 });
let said = "";
for (const s of [work.stdout, work.stderr]) s.on("data", (d) => (said += d));
const code = await new Promise((f) => work.on("close", f));
service.stop(true);
console.log(said.trim(), "\n--- what it was told back");
for (const h of heard) console.log(h.slice(0, 400));
assert.equal(code, 0, "it worked to the end");
assert.match(heard[0], /raea render/, "it can run raea");
assert.match(heard[1], /The film/, "it can look at its files");
assert(!existsSync(out), "it can't write outside");
assert.equal(readFileSync(notes, "utf8").trim(), "It wrote this.");
console.log(`${name} works in raea here`);
