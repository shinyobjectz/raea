// The apps a workspace uses: one list of them, what an agent may do in one, a folder that's kept up with, and work that
// starts from anywhere. The two services behind them are one small made-up one.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { merge } from "../../sdk/market.ts";
import { clear, folder, lend, until } from "./clear.mjs";

const { root, put } = folder("apps"),
  FOLDER = "https://drive.google.com/drive/folders/abcdefghij123";
put("workspace.md", "---\nname: Oak\nagent: nobody\n---\n");
put("cedar/space.md", `---\nname: Cedar\nfolders: [${FOLDER}]\nidentity: [acorn, birch]\n---\n`);
put("cedar/may/brief.md", "---\nname: May\n---\nAll about May.\n");
for (const n of ["acorn", "birch"])
  put(`identities/${n}/identity.md`, `---\nname: ${n}\nlogo: logo.png\n---\n`);
put("identities/acorn/logo.png", "x");

const kit = (slug, more = {}) => ({
    slug,
    name: slug,
    auth_schemes: ["OAUTH2"],
    composio_managed_auth_schemes: ["OAUTH2"],
    meta: { description: "One. Two.", categories: [{ name: "crm" }] },
    ...more,
  }),
  TAGS = {
    SHEETS_LIST_ROWS: ["readOnlyHint"],
    SHEETS_ADD_ROW: ["createHint"],
    SHEETS_DELETE_ROW: ["destructiveHint"],
  },
  done = [];
let there = [{ id: "a", name: "one.png", size: "3", mimeType: "image/png" }],
  rows = [{ id: "r0", fields: { Name: "Old", Status: "Ready" } }];
const others = Bun.serve({
  port: 0,
  async fetch(req) {
    const at = new URL(req.url).pathname.replace("/apps/", ""),
      body = req.method === "POST" ? await req.json() : {};
    if (at === "toolkits") return Response.json({ items: [kit("sheets"), kit("googledrive")] });
    if (at === "auth_configs") return Response.json({ items: [] });
    if (at === "connected_accounts")
      return Response.json({
        items: ["sheets", "googledrive"].map((slug) => ({
          id: slug,
          user_id: "mine",
          status: "ACTIVE",
          created_at: "1",
          toolkit: { slug },
        })),
      });
    if (at === "tools")
      return Response.json({
        items: Object.entries(TAGS).map(([slug, tags]) => ({
          slug,
          tags,
          description: "d",
          input_parameters: { properties: { row: { type: "string", description: "which" } } },
        })),
      });
    if (at.startsWith("tools/execute/")) {
      const name = at.split("/")[2];
      if (name === "proxy")
        return Response.json({ binary_data: { url: `${others.url}part` }, status: 206 });
      done.push(name);
      return Response.json({
        successful: true,
        data: name.endsWith("GET_FILE_METADATA")
          ? { id: "f", name: "Day two", mimeType: "application/vnd.google-apps.folder" }
          : name.endsWith("FIND_FILE")
            ? { files: there }
            : { records: rows },
      });
    }
    const name = at.split("/")[1];
    return at === "/part"
      ? new Response("abc")
      : Response.json({ slug: name, tags: TAGS[name], toolkit: { slug: "sheets" } });
  },
});
let s, back;
beforeAll(async () => {
  back = lend({
    RAEA_OUTSIDE: `${others.url}`.replace(/\/$/, ""),
    COMPOSIO_API_KEY: "test",
    RAEA_MINUTE: "40",
  });
  s = (await import("../../sdk/serve.ts")).serve(root, { port: 0, person: "ann" });
});
afterAll(() => {
  back();
  s.stop();
  others.stop(true);
  clear(root);
});

test("two services are one list: each app once, and none offered that can't be connected", () => {
  const all = merge(
      [
        kit("metaads"),
        kit("notion"),
        kit("notion_mcp"),
        kit("lonely_mcp", { name: "Lonely MCP" }),
        kit("weather", { no_auth: true }),
        kit("shut", { composio_managed_auth_schemes: [] }),
        kit("ours", { composio_managed_auth_schemes: [] }),
        kit("keyed", { auth_schemes: ["API_KEY"], composio_managed_auth_schemes: [] }),
      ],
      new Set(["ours"]),
      true,
    ),
    of = (id) => all.filter((a) => a.id === id);
  expect(of("metaads")).toHaveLength(1);
  expect(of("metaads")[0].name).toBe("Meta Ads");
  expect([of("notion_mcp"), of("weather")]).toEqual([[], []]);
  expect(of("lonely_mcp")[0].name).toBe("Lonely");
  expect(["shut", "ours", "keyed"].map((id) => !!of(id)[0].soon)).toEqual([true, false, false]);
  expect(of("notion")[0]).toMatchObject({ group: "Sales", says: "One." });
});

test("an agent uses its step's apps by asking raea, and takes nothing away", async () => {
  const { relay, use } = await import("../../sdk/relay.ts"),
    dir = join(root, "cedar/may"),
    { box, end } = relay(dir, ["sheets"], "change");
  process.env.RAEA_APPS = box;
  try {
    expect(JSON.parse(await use([]))).toEqual({ apps: ["sheets"] });
    const tools = JSON.parse(await use(["sheets", "add a row"]));
    expect(tools.map((t) => [t.tool, t.changes])).toEqual([
      ["SHEETS_LIST_ROWS", false],
      ["SHEETS_ADD_ROW", true],
    ]);
    expect(tools[0].takes).toEqual({ row: "string, which" });
    expect(await use(["sheets", "SHEETS_ADD_ROW", '{"row": "1"}'])).toContain("records");
    await expect(use(["sheets", "SHEETS_DELETE_ROW"])).rejects.toThrow("takes something away");
    await expect(use(["googledrive", "x"])).rejects.toThrow("isn't one of this step's apps");
    await expect(use(["sheets", "SHEETS_ADD_ROW", "{"])).rejects.toThrow("is JSON");
    // whatever its apps are, it can look for what's like some words, and it's told when it asks wrongly
    const { likened } = await import("../../sdk/relay.ts");
    await expect(likened(["a dog"], "nowhere")).rejects.toThrow("--on is made or footage");
  } finally {
    delete process.env.RAEA_APPS;
    end();
  }
  expect(existsSync(box)).toBe(false);
  const { app } = await import("../../sdk/outside.ts");
  await expect(app("run/SHEETS_ADD_ROW", { app: "sheets", args: {}, may: "read" })).rejects.toThrow(
    "only look",
  );
  await expect(
    app("run/SHEETS_LIST_ROWS", { app: "googledrive", args: {}, may: "read" }),
  ).rejects.toThrow("googledrive has no SHEETS_LIST_ROWS");
});

test("a folder is kept up with, and nothing that's here is written over or taken out", async () => {
  const here = (f) => join(root, "cedar/files", f),
    known = () => JSON.parse(readFileSync(join(root, "cedar/folders.json"), "utf8"))[FOLDER];
  put("cedar/files/two.png", "somebody's own");
  await until(() => existsSync(here("one.png")));
  there = [{ id: "b", name: "two.png", size: "3", mimeType: "image/png" }];
  await until(() => existsSync(here("Day two two.png")));
  expect(readFileSync(here("two.png"), "utf8")).toBe("somebody's own");
  expect(existsSync(here("one.png"))).toBe(true);
  expect(known()).toMatchObject({ app: "googledrive", name: "Day two" });
  expect(known().files).toEqual(["files/Day two two.png"]);
  expect(known().wrong).toBeUndefined();
}, 30e3);

test("work starts from any app, as an agent worked out once how to look", async () => {
  put(
    "workflow/starts/rows.md",
    "---\nname: Rows\nspace: cedar\nfrom: [sheets]\nlook: Rows marked ready\n---\nBe quick.\n",
  );
  const { starts, wrong } = await import("../../sdk/starts.ts"),
    it = () => wrong(root, starts(root)[0]);
  expect(it()).toContain("hasn’t worked out");
  put(
    "workflow/starts/rows.json",
    JSON.stringify({
      tool: "SHEETS_LIST_ROWS",
      list: "records",
      key: "id",
      name: "fields.Name",
      text: ["fields.Brief", "fields.None"],
      where: { "fields.Status": "ready" },
    }),
  );
  expect(it()).toBeUndefined();
  const n = done.filter((t) => t === "SHEETS_LIST_ROWS").length;
  await until(() => done.filter((t) => t === "SHEETS_LIST_ROWS").length > n);
  rows = [
    ...rows,
    { id: "r1", fields: { Name: "June", Brief: "Sell more.", Status: "Ready" } },
    { id: "r2", fields: { Name: "July", Brief: "Not yet.", Status: "Draft" } },
  ];
  await until(() => existsSync(join(root, "cedar/june/brief.md")));
  const brief = readFileSync(join(root, "cedar/june/brief.md"), "utf8");
  expect(brief).toContain("Sell more.\n\nBe quick.");
  expect(["old", "july"].map((p) => existsSync(join(root, "cedar", p)))).toEqual([false, false]);
}, 30e3);

test("a form is given briefs there are already, and a space may be for several", async () => {
  const { brief, lacks } = await import("../../sdk/edit/form.ts"),
    form = [
      { name: "What", kind: "long", of: [], needed: true },
      { name: "Go by", kind: "briefs", of: [], needed: true },
    ];
  expect(lacks(form, { said: { What: "x" } })?.name).toBe("Go by");
  const { text } = brief(form, { said: { What: "x" }, briefs: ["may"] });
  expect(text).toContain("Go by these briefs too: ../may/brief.md.");
  const { spaces } = await fetch(`${s.url}api`).then((r) => r.json());
  expect(spaces[0].lists.identity).toEqual(["acorn", "birch"]);
});
