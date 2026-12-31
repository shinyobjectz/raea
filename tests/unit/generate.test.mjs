// What a model makes, and the phone: priced before it's made, held to what a project may spend, written down once, and
// nothing in or out but the project's own files. The service behind it is a small made-up one.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clear, folder, lend } from "./clear.mjs";

const { root, put } = folder("made"),
  dir = join(root, "cedar/may");
let cents = 2,
  ends = "succeeded",
  asked = [];
const made = Bun.serve({
  port: 0,
  async fetch(req) {
    const at = `${req.method} ${new URL(req.url).pathname.replace("/made/v1/", "")}`,
      body = /json/.test(req.headers.get("content-type") ?? "") ? await req.json() : {};
    asked.push([at, body]);
    if (at === "GET models")
      return Response.json({
        models: [
          { id: "paint", kind: "image", name: "Paint", pricing: { display: "2c" } },
          { id: "film", kind: "video", name: "Film", mediaRoles: { reference_images: 4 } },
        ],
      });
    if (at === "POST cost") return Response.json({ cost: { customerCostCents: cents } });
    if (at === "POST media")
      return Response.json({
        media: { id: "media_1" },
        upload: { url: `${made.url}put`, headers: {} },
      });
    if (at === "POST generations")
      return Response.json({ id: "job_1", status: "processing", costCents: cents });
    if (at === "GET generations/job_1")
      return Response.json({
        id: "job_1",
        status: ends,
        result: { assets: [{ url: `${made.url}file` }] },
      });
    return at.endsWith("/file") ? new Response("abc") : Response.json({});
  },
});
let generate, back;
beforeAll(async () => {
  put("workspace.md", "---\nname: Oak\nlimit: 40\n---\n");
  put("cedar/may/face.png", "x");
  back = lend({
    RAEA_OUTSIDE: `${made.url}`.replace(/\/$/, ""),
    MADE_API_KEY: "test",
    RAEA_PHONES: "",
    RAEA_PHONE_AT: root,
  });
  ({ generate } = await import("../../sdk/generate.ts"));
});
afterAll(() => {
  back();
  made.stop(true);
  clear(root);
});
const book = join(root, "spent.csv");
beforeEach(() => {
  [cents, ends, asked] = [2, "succeeded", []];
  rmSync(book, { force: true });
});
const spent = async () => (await import("../../sdk/identity.ts")).spent(root, "what").generate ?? 0,
  starts = () => asked.filter(([at]) => at === "POST generations");

test("one is priced, made, and written down once at that price", async () => {
  const is = await generate(dir, {
    model: "film",
    prompt: "She waves",
    out: "wave.mp4",
    with: ["face.png"],
  });
  expect(is).toMatchObject({ file: "wave.mp4", cost: "$0.02" });
  expect(readFileSync(join(dir, "wave.mp4"), "utf8")).toBe("abc");
  expect(starts()[0][1]).toMatchObject({
    max_cost_cents: 2,
    medias: [{ role: "reference_images", value: "media_1" }],
  });
  expect(await spent()).toBeCloseTo(0.02);
  await expect(generate(dir, { model: "film", prompt: "x", out: "wave.mp4" })).rejects.toThrow(
    "another name",
  );
});
test("what couldn't be made isn't paid for", async () => {
  ends = "failed";
  await expect(generate(dir, { model: "paint", prompt: "x", out: "a.png" })).rejects.toThrow(
    "couldn't be made",
  );
  expect(await spent()).toBeCloseTo(0);
});
test("a dear one isn't made, nor one past what the project or the month may spend", async () => {
  const one = (asked) => generate(dir, { model: "paint", prompt: "x", out: "b.png" }, asked),
    put = (usd, whose = "cedar/may") =>
      writeFileSync(book, `${new Date().toISOString()},${whose},generate paint,${usd}\n`);
  cents = 600;
  await expect(one()).rejects.toThrow("$6.00, and one may cost $5.00");
  cents = 100;
  put(14.5);
  await expect(one()).rejects.toThrow(/^It has generated \$14.50/);
  expect(starts()).toHaveLength(0);
  put(41, "birch/june");
  await expect(one()).rejects.toThrow();
  expect(starts()).toHaveLength(0);
  // somebody let it go on
  put(14.5);
  expect((await one(1)).project).toBe("$15.50 of $30.00");
});
test("nothing outside the project goes in or out", async () => {
  writeFileSync(join(root, "theirs.png"), "x");
  symlinkSync(join(root, "theirs.png"), join(dir, "link.png"));
  symlinkSync(join(root, "not-yet.png"), join(dir, "nowhere.png"));
  symlinkSync(dir, join(root, "back"));
  symlinkSync(join(dir, "face.png"), join(root, "back.png"));
  for (const w of [
    { out: "../a.png" },
    // a link that leads to nothing yet, and links outside that come back in
    { out: "nowhere.png" },
    { out: "../../back" },
    { out: "c.png", with: ["../../back.png"] },
    { out: "/tmp/a.png" },
    { out: "c.png", with: ["link.png"] },
  ])
    await expect(
      generate(dir, {
        model: w.with ? "film" : "paint",
        prompt: "x",
        ...w,
        ...(w.with && { out: "c.mp4" }),
      }),
    ).rejects.toThrow("isn't in this project");
  expect(starts()).toHaveLength(0);
});
test("a workspace reaches the models, and nothing of the account behind them", async () => {
  const { gate } = await import("../../sdk/outside.ts"),
    at = gate("oak");
  for (const path of ["made/v1/keys", "made/v1/ledger", "made/v1/generations", "made/v1/media"])
    expect((await at(new Request(`http://door/${path}`))).status).toBe(404);
  expect((await at(new Request("http://door/made/v1/models"))).status).toBe(200);
});
test("a step's own tools are asked for like an app, and only the ones it names", async () => {
  const { relay, use } = await import("../../sdk/relay.ts"),
    { box, end } = relay(dir, ["generate"], "change");
  process.env.RAEA_APPS = box;
  try {
    expect(await use(["generate", JSON.stringify({ model: "image" })])).toContain('"paint"');
    await expect(use(["phone", "see"])).rejects.toThrow("isn't one of this step's apps");
  } finally {
    delete process.env.RAEA_APPS;
    end();
  }
});
test("the phone answers only the workspaces it's for, and a film is the project's file", async () => {
  const { gate } = await import("../../sdk/outside.ts"),
    { fromAgent } = await import("../../sdk/phone.ts"),
    { own } = await import("../../sdk/generate.ts"),
    heard = [],
    phone = Bun.serve({
      unix: join(root, "mine.sock"),
      fetch(req) {
        heard.push([new URL(req.url).pathname, req.headers.get("x-raea-agent")]);
        return new Response("film");
      },
    });
  process.env.RAEA_PHONES = "mine";
  expect((await gate("oak")(new Request("http://door/phone/see"))).status).toBe(503);
  await fromAgent("done", ["take-1.mp4"], (f) => own(dir, f));
  expect(readFileSync(join(dir, "take-1.mp4"), "utf8")).toBe("film");
  expect(heard).toEqual([["/done", "yes"]]);
  await expect(fromAgent("done", ["../take.mp4"], (f) => own(dir, f))).rejects.toThrow("isn't in");
  await expect(fromAgent("type", ["x"], (f) => own(dir, f))).rejects.toThrow("raea phone open");
  phone.stop(true);
  expect(existsSync(join(root, "take.mp4"))).toBe(false);
});
test("touches and words are only ever touches and words", async () => {
  const { touch, typed, front, button } = await import("../../sdk/phone.ts");
  expect(touch([0, "tap", 540, 960])).toBe("input tap 540 960");
  expect(touch([0, "tap", 1900, 500])).toBe("input tap 1900 500");
  for (const bad of [
    [0, "tap", 5000, 1],
    [0, "tap", "1; reboot", 1],
    [0, "text", 1, 1],
    [0, "swipe", 1, 1],
  ])
    expect(() => touch(bad)).toThrow();
  expect(typed("a b'; reboot")).toBe(
    "input text 'a'; input keyevent 62; input text 'b'\\'';'; input keyevent 62; input text 'reboot'",
  );
  expect(front("mCurrentFocus=Window{98 u0 com.oak.game/com.oak.Main}")).toBe("com.oak.game");
  expect(front("mCurrentFocus=null")).toBeUndefined();
  expect(
    button('<node text="Install" content-desc="" bounds="[100,200][300,260]" />', ["Install"]),
  ).toEqual([200, 230]);
});
