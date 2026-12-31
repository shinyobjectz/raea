// A client's own part, all the way through: two of them in raea's project on this computer, asked by raea's own server as its
// page does and as an agent does. `bun part.test.mjs [--stay]`, which leaves the page up to look at.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assemble } from "./parts.mjs";
import { up } from "./up.mjs";

const here = import.meta.dir,
  at = mkdtempSync(join(tmpdir(), "parts-"));
let db,
  s,
  others,
  signedIn = true;
const asked = [];
try {
  symlinkSync(join(here, "node_modules"), join(at, "node_modules"));
  assemble(at, { harbour: join(here, "example"), oak: join(here, "new") });
  db = await up(at, { quiet: true });
  Object.assign(process.env, {
    RAEA_DATA: db.url,
    RAEA_DATA_KEY: db.key,
    RAEA_WORKSPACE: "harbour",
    RAEA_HOME: join(at, "home"),
  });
  // stands in for Composio, which has our key and an account of this client's
  others = Bun.serve({
    port: 0,
    async fetch(req) {
      const at = new URL(req.url).pathname,
        body = req.method === "POST" && (await req.json());
      asked.push({ at, body, key: req.headers.get("x-api-key") });
      if (at.startsWith("/apps/connected_accounts"))
        return Response.json({
          items: signedIn
            ? [
                {
                  id: "slack-harbour",
                  user_id: "harbour",
                  status: "ACTIVE",
                  toolkit: { slug: "slack" },
                  created_at: "2026-12-01",
                },
              ]
            : [],
        });
      if (at.startsWith("/apps/tools/execute/"))
        return Response.json({ successful: true, data: {} });
      return Response.json({ slug: "SLACK_SEND_MESSAGE", toolkit: { slug: "slack" }, tags: [] });
    },
  });
  const project = join(at, "harbour/cedar/may");
  const root = join(at, "harbour");
  mkdirSync(root);
  writeFileSync(join(root, "workspace.md"), "---\nname: Harbour\n---\n");
  mkdirSync(project, { recursive: true });
  writeFileSync(join(root, "cedar/space.md"), "---\nname: Cedar\n---\n");
  writeFileSync(join(project, "brief.md"), "---\nname: May\n---\n");
  Object.assign(process.env, {
    RAEA_OUTSIDE: `http://localhost:${others.port}`,
    COMPOSIO_API_KEY: "our-key",
    COMPOSIO_PREFIX: "",
  });
  const { serve } = await import("../sdk/serve.ts"),
    { gate } = await import("../sdk/outside.ts"),
    { before, fromAgent } = await import("../sdk/own.ts");
  s = serve(root, { port: 0, person: "ana" });
  const ask = async (body) => {
      const r = await fetch(
        new URL("api/own", s.url),
        body && { method: "POST", body: JSON.stringify(body) },
      );
      return { ok: r.ok, is: await r.json() };
    },
    row = async (name) => (await ask()).is.settings[0].rows.find((x) => x.name === name),
    set = (name, value, to = "emulator") => ask({ at: to, name, value });

  assert.equal((await ask()).is.settings[0].title, "Android");
  assert.equal((await row("Turn off after")).is, "15 minutes");
  assert.ok((await set("Turn off after", "1 hour")).ok);
  assert.equal((await row("Turn off after")).is, "1 hour");
  assert.match((await set("Turn off after", "never")).is.error, /can't be that/);
  assert.match((await set("Agents may use it", "yes")).is.error, /can't be that/);
  assert.match((await set("Something else", true)).is.error, /no setting/);

  // an agent finds what there is, uses it, and is told when it may not
  assert.match(await fromAgent([], "raea"), /raea own film-app app=…/);
  assert.match(
    await fromAgent(["film-app", "app=com.example.boats"], "raea"),
    /waiting to be filmed/,
  );
  assert.equal((await row("Waiting to be filmed")).is, "1 app");
  await assert.rejects(fromAgent(["film-app"], "raea"), /needs app/);

  // a tool has raea ask Slack for it, as this client and nobody else, and says so when it couldn't be told
  const slack = (n) =>
    fromAgent(["film-app", `app=com.example.${n}`, "channel=#filming"], "raea", project);
  assert.match(await slack("one"), /one is waiting to be filmed$/);
  const [said] = asked.filter((x) => x.at.endsWith("execute/SLACK_SEND_MESSAGE"));
  assert.deepEqual(
    [said.key, said.body.user_id, said.body.connected_account_id, said.body.arguments],
    [
      "our-key",
      "harbour",
      "slack-harbour",
      {
        channel: "#filming",
        markdown_text: "com.example.one is to be filmed for May",
      },
    ],
  );
  signedIn = false;
  assert.match(await slack("two"), /Slack wasn't told: slack isn't connected/);
  await set("Forget what's waiting", true);
  await fromAgent(["film-app", "app=com.example.boats"], "raea");
  await assert.rejects(fromAgent(["film-app", "app=x", "by=y"], "raea"), /takes no by/);
  const going = { space: "a", project: "b", title: "B", to: ["instagram"], videos: [] };
  await before(going);
  await set("Film first", true);
  await assert.rejects(before(going), /com.example.boats is still to be filmed/);
  await set("Agents may use it", false);
  const told = asked.length;
  await assert.rejects(
    fromAgent(["film-app", "app=com.example.x", "channel=#filming"], "raea", project),
    /may not use the phone/,
  );
  assert.equal(asked.length, told, "what's refused isn't told to anybody");
  await set("Agents may use it", true);

  // one that has nothing of its own sees nothing, an agent can't change settings, and no key opens somebody else's
  const other = gate("oak"),
    say = (g, what, body, agent) =>
      g(
        new Request(`http://door/own/${what}`, {
          method: "POST",
          headers: agent ? { "x-raea-agent": "yes" } : {},
          body: JSON.stringify(body),
        }),
      ).then((r) => r.json().then((is) => ({ status: r.status, ...is })));
  assert.deepEqual((await say(other, "read", {})).is, { settings: [], tools: [] });
  assert.deepEqual((await say(other, "read", { of: "harbour" })).is, { settings: [], tools: [] });
  const change = { at: "emulator", name: "Android version", value: "14", who: "x" };
  assert.equal((await say(other, "set", { ...change, of: "harbour" })).status, 400);
  assert.equal((await say(gate("harbour"), "set", change, true)).status, 404);
  assert.deepEqual((await say(gate("elsewhere"), "read", {})).is, { settings: [], tools: [] });
  const raw = await fetch(`${db.url}/api/query`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: "part:read", args: { of: "harbour", key: "00" }, format: "json" }),
  }).then((r) => r.json());
  assert.equal(raw.status, "error");
  assert.equal((await row("Android version")).is, "16");
  console.log("all of it holds");
  if (process.argv.includes("--stay")) {
    console.log(`${s.url}`);
    await new Promise((go) => process.once("SIGTERM", go));
  }
} finally {
  s?.stop();
  others?.stop(true);
  db?.stop();
  rmSync(at, { recursive: true, force: true });
}
process.exit(process.exitCode ?? 0);
