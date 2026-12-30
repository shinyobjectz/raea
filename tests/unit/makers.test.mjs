// The same thing asked of whoever has the model, by whom it's asked and with whose key; who and what it goes by; and the same
// from a client's own program. The services are small made-up ones that answer as the real ones do.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clear, folder, lend, until } from "./clear.mjs";

const { root, put } = folder("makers"),
  oak = join(root, "oak"),
  dir = join(oak, "cedar/may"),
  keys = join(root, ".door/makers/oak.json");
let asked = [],
  known = true,
  price = { status: "complete", cost_total: "0.4" },
  slow = false;
const url = { type: "string" },
  FAL = (id, fields, required = ["prompt"]) => ({
    endpoint_id: id,
    metadata: { category: id.split("/").at(-1) },
    openapi: {
      paths: { [`/${id}`]: { post: {} } },
      components: {
        schemas: { SeedInput: { required, properties: { prompt: { type: "string" }, ...fields } } },
      },
    },
  }),
  seconds = { duration: { type: "string", enum: ["4", "5", "8"] } },
  HAS = {
    made: [
      {
        ...{ id: "seedance_2_6", kind: "video", name: "Seedance 2.6", durations: [4, 30] },
        mediaRoles: { start_image: "image_url", end_image: "end_image_url" },
      },
      {
        ...{ id: "seedance_2_6_reference", kind: "video", name: "Seedance 2.6 (Reference)" },
        ...{ mediaRoles: { image: "reference_images[]" }, mediaLimits: { image: 3 } },
        requiredMedia: ["image"],
      },
      { id: "nano_banana_3", kind: "image", name: "Nano Banana 3" },
      {
        ...{ id: "nano_banana_2", kind: "image", name: "Nano Banana 2", defaultResolution: "0.5K" },
        costPerResolution: { "0.5K": 0.06, "1K": 0.08, "2K": 0.12 },
      },
    ],
    fal: [
      FAL("bytedance/seedance-2.6/text-to-video", seconds),
      FAL("bytedance/seedance-2.6/image-to-video", { ...seconds, image_url: url }, ["image_url"]),
      FAL("bytedance/seedance-2.6/reference-to-video", {
        ...{ ...seconds, middle_image_url: url },
        reference_image_urls: { type: "array", maxItems: 4, description: "as @Image1, @Image2" },
        reference_audio_urls: { type: "array", maxItems: 2 },
      }),
    ],
    videos: [
      {
        ...{ id: "bytedance/seedance-2.6", name: "ByteDance: Seedance 2.6" },
        ...{ supported_durations: [4, 30], supported_resolutions: ["720p", "4K"] },
        ...{ supported_frame_images: ["first_frame"], pricing_skus: { duration_seconds: "0.1" } },
      },
    ],
    images: [{ id: "google/gemini-nano-banana-3", supported_parameters: {} }],
  };
const there = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname, search } = new URL(req.url),
      at = `${req.method} ${pathname.slice(1)}`,
      body =
        /json/.test(req.headers.get("content-type") ?? "") && req.method !== "GET"
          ? await req.json()
          : {},
      is = (x) => Response.json(x);
    asked.push([at, body, req.headers.get("authorization")]);
    if (at.endsWith("/try")) return Response.json({}, { status: known ? 200 : 401 });
    if (slow && at.startsWith("GET made/v1/generations/")) return is({ status: "processing" });
    return (
      {
        "GET made/v1/models": () => is({ models: HAS.made }),
        "POST made/v1/cost": () => is({ cost: { customerCostCents: 30 } }),
        "POST made/v1/media": () =>
          is({
            media: { id: `m${asked.length}` },
            upload: { url: `${there.url}put`, headers: {} },
          }),
        "POST made/v1/generations": () => is({ id: "j1", status: "processing", costCents: 30 }),
        "GET made/v1/generations/j1": () =>
          is({ status: "succeeded", result: { assets: [{ url: `${there.url}file` }] } }),
        "GET fal/models": () =>
          is({
            models: HAS.fal.filter(
              (m) =>
                !search.includes("endpoint_id") ||
                search.includes(encodeURIComponent(m.endpoint_id)),
            ),
          }),
        "POST fal/models/pricing/estimate": () => is({ items: [price] }),
        "POST fal/upload/storage/upload/initiate": () =>
          is({ upload_url: `${there.url}put`, file_url: `https://fal.media/${body.file_name}` }),
        "GET fal/queue/bytedance/seedance-2.6/requests/r1/status": () =>
          is({ status: "COMPLETED" }),
        "GET fal/queue/bytedance/seedance-2.6/requests/r1": () =>
          is({ video: { url: `${there.url}file` } }),
        "GET openrouter/videos/models": () => is({ data: HAS.videos }),
        "GET openrouter/images/models": () => is({ data: HAS.images }),
        "GET openrouter/images/models/google/gemini-nano-banana-3/endpoints": () =>
          is({
            endpoints: [{ pricing: [{ billable: "output_image", unit: "token", cost_usd: 1e-5 }] }],
          }),
        "POST openrouter/videos": () => is({ id: "v1", status: "pending" }),
        "GET openrouter/videos/v1": () => is({ status: "completed", usage: { cost: 0.35 } }),
        "GET openrouter/videos/v1/content": () => new Response("abc"),
        "GET mine/models": () => is({ data: [{ id: "flux-local" }] }),
        "POST mine/images/generations": () =>
          is({ data: [{ b64_json: Buffer.from("\x89PNG").toString("base64") }] }),
        "GET file": () => new Response("abc"),
      }[at]?.() ??
      (at.startsWith("POST fal/queue/")
        ? is({
            request_id: "r1",
            response_url: "https://queue.fal.run/bytedance/seedance-2.6/requests/r1",
          })
        : is({}))
    );
  },
});
let generate, gate, back, s;
const has = (...ids) => {
    mkdirSync(join(root, ".door/makers"), { recursive: true });
    const at = { mine: { at: "http://10.0.0.2:8080/v1", price: 0 } };
    writeFileSync(keys, JSON.stringify(ids.map((id) => ({ id, key: `${id}-key`, ...at[id] }))));
  },
  sent = (at) => asked.find(([x]) => x === at),
  one = async (w) => {
    rmSync(join(dir, "a.mp4"), { force: true });
    return generate(dir, { model: "seedance-2.6", prompt: "She waves", out: "a.mp4", ...w });
  };
beforeAll(async () => {
  put("oak/workspace.md", "---\nname: Oak\n---\n");
  put("elm/workspace.md", "---\nname: Elm\n---\n");
  put("oak/people/ann.md", "---\nemail: ann@oak.example\nrole: admin\n---\n");
  put("oak/people/bob.md", "---\nemail: bob@oak.example\n---\n");
  put("oak/cedar/space.md", "---\nname: Cedar\n---\n");
  put("oak/cedar/may/brief.md", "May");
  put("oak/cedar/may/face.png", "x");
  put(
    "oak/identities/mara/identity.md",
    "---\nname: Mara\nkind: person\nmade: yes\npictures: [face.png, sheet.png]\nvoice: voice.mp3\n---\nWalks fast.\n",
  );
  for (const f of ["face.png", "sheet.png", "voice.mp3"]) put(`oak/identities/mara/${f}`, f);
  put("oak/identities/joe/identity.md", "---\nname: Joe\nkind: person\npictures: joe.png\n---\n");
  put("oak/identities/joe/joe.png", "x");
  put(
    "oak/identities/cup/identity.md",
    "---\nname: The cup\nkind: product\npictures: cup.png\n---\n",
  );
  put("oak/identities/cup/cup.png", "x");
  back = lend({
    ...{ RAEA_OUTSIDE: `${there.url}`.replace(/\/$/, ""), RAEA_HOME: join(root, "home") },
    ...{ MADE_API_KEY: "raeas-key", FAL_KEY: undefined, OPENROUTER_API_KEY: "brains-key" },
    ...{ RAEA_MAKERS: "made", RAEA_MAKER_AT: undefined, RAEA_DOOR: undefined },
    ...{ WORKOS_API_KEY: undefined, WORKOS_CLIENT_ID: undefined, RAEA_URL: undefined },
  });
  ({ gate } = await import("../../sdk/outside.ts"));
  // the door is asked as a workspace asks it: by its socket
  const door = Bun.serve({ unix: join(root, "d.sock"), fetch: (r) => gate("oak", keys)(r) });
  process.env.RAEA_DOOR = join(root, "d.sock");
  s = { stop: () => door.stop(true) };
  ({ generate } = await import("../../sdk/generate.ts"));
});
afterAll(() => {
  s.stop();
  delete process.env.RAEA_DOOR;
  back();
  there.stop(true);
  clear(root);
});
beforeEach(() => {
  [asked, known, slow] = [[], true, false];
  price = { status: "complete", cost_total: "0.4" };
  rmSync(join(oak, "spent.csv"), { force: true });
  has();
});
const book = () => readFileSync(join(oak, "spent.csv"), "utf8");

test("a model has one name, however each source writes it", async () => {
  const { named, same } = await import("../../sdk/makers.ts");
  for (const [name, ...ids] of [
    [
      "seedance-2.6-flash",
      ...["seedance_2_6_flash", "seedance_2_6_flash_reference", "bytedance/seedance-2.6-flash"],
      "bytedance/seedance-2.6/flash/reference-to-video",
    ],
    ["kling-4.5-preview", "kling_4_5_preview", "kling/v4.5-preview/text-to-video"],
    ["wan-3-prime", "wan_3_0_prime", "alibaba/wan-3.0-prime"],
    ["nano-banana-3", "nano_banana_3", "google/gemini-nano-banana-3", "google/nano-banana-3/edit"],
    ["kling-3-pro", "kling_3_pro_i2v", "fal-ai/kling-video/v3/pro/image-to-video"],
  ])
    for (const id of ids)
      expect([id, same({ id, name: named(id, "image") }, name)]).toEqual([id, true]);
  // and what isn't the same isn't
  const is = { id: "seedance_2_6", name: "seedance-2.6" };
  for (const other of ["seedance-2.5", "seedance-2.6-flash", "seedance-2.6-edit", "seedance"])
    expect(same(is, other)).toBe(false);
});
test("the same line is made by whoever has it, in the words each wants", async () => {
  const w = { with: ["face.png"], seconds: 5 };
  expect(await one(w)).toMatchObject({ cost: "$0.30", by: "made.app" });
  expect(sent("POST made/v1/generations").slice(1)).toMatchObject([
    { model: "seedance_2_6_reference", duration: 5, medias: [{ role: "image" }] },
    "Bearer raeas-key",
  ]);
  has("fal");
  expect(await one(w)).toMatchObject({ cost: "$0.40", by: "fal.ai, on your own account" });
  expect(sent("POST fal/queue/bytedance/seedance-2.6/reference-to-video")).toMatchObject([
    "POST fal/queue/bytedance/seedance-2.6/reference-to-video",
    { duration: "5", reference_image_urls: ["https://fal.media/face.png"] },
    "Key fal-key",
  ]);
  has("openrouter");
  // it's priced by its list, and what it came to is what's written down
  expect(await one({ ...w, with: ["first=face.png"] })).toMatchObject({ cost: "$0.35" });
  expect(sent("POST openrouter/videos")[1]).toMatchObject({
    duration: 5,
    frame_images: [{ frame_type: "first_frame", image_url: { url: "data:image/png;base64,eA==" } }],
  });
  expect(sent("POST openrouter/videos")[2]).toBe("Bearer openrouter-key");
  has("mine");
  const is = await generate(dir, {
    model: "flux-local",
    prompt: "A cup",
    out: "b.png",
    shape: "9:16",
  });
  expect(is).toMatchObject({ file: "b.png", cost: "$0.00" });
  expect(sent("POST mine/images/generations")[1]).toMatchObject({ size: "576x1024" });
  expect(book()).toContain("cedar/may,generate seedance-2.6,0.3");
  expect(book()).toContain("cedar/may,yours seedance-2.6,0.4");
});
test("one that can't take what's given is passed over, and it's said when none can", async () => {
  has("openrouter", "fal");
  put("oak/cedar/may/voice.mp3", "x");
  expect(await one({ with: ["face.png", "voice.mp3"] })).toMatchObject({
    by: "fal.ai, on your own account",
  });
  // a part of a model's own has its own name
  await one({ with: ["face.png", "middle_image=face.png"] });
  expect(asked.findLast(([x]) => x.startsWith("POST fal/queue"))[1]).toMatchObject({
    middle_image_url: "https://fal.media/face.png",
  });
  has("openrouter");
  await expect(one({ with: ["voice.mp3"], model: "nano-banana-3" })).rejects.toThrow();
  await expect(one({ model: "nothing-9" })).rejects.toThrow("there's no nothing-9 here");
  await expect(one({ seconds: 5, set: { duration: 30 } })).rejects.toThrow("no duration to set");
});
test("a picture is never smaller than it need be without being asked", async () => {
  for (const [size, is] of [
    [undefined, "1K"],
    ["2k", "2K"],
    ["0.5K", "0.5K"],
  ]) {
    asked = [];
    await generate(dir, {
      model: "nano-banana-2",
      prompt: "A cup",
      out: `${is}.png`,
      size,
      price: true,
    });
    expect(sent("POST made/v1/cost")[1].resolution).toBe(is);
  }
});
test("what has no price beforehand isn't made", async () => {
  has("fal");
  for (const no of [
    { status: "partial", cost_subtotal: "0.1" },
    { error: { type: "not_supported" } },
  ]) {
    price = no;
    await expect(one()).rejects.toThrow("doesn't say beforehand");
  }
  has("openrouter");
  await expect(
    generate(dir, { model: "google/gemini-nano-banana-3", prompt: "x", out: "c.png" }),
  ).rejects.toThrow("doesn't say beforehand");
  expect(asked.some(([x]) => /^POST (fal\/queue|openrouter\/(videos|images))/.test(x))).toBe(false);
  expect(existsSync(join(oak, "spent.csv"))).toBe(false);
});
test("a film's price is the most its list could come to", async () => {
  const { filmPrice, picturePrice } = await import("../../sdk/makers.ts"),
    m = {
      supported_durations: [4, 8],
      pricing_skus: {
        ...{ duration_seconds_with_audio: "0.12", duration_seconds_without_audio: "0.10" },
        ...{ duration_seconds_with_audio_4k: "0.30", cents_per_image_input: "2" },
        minimum_cents_per_generation: "50",
      },
    },
    of = (w) => +filmPrice(m, { files: [], ...w }).toFixed(4);
  expect(of({ seconds: 8, size: "4K" })).toBe(2.4);
  expect(of({ seconds: 8, size: "720p" })).toBe(0.96);
  expect(of({ seconds: 8, size: "720p", set: { generate_audio: false } })).toBe(0.8);
  expect(of({ seconds: 8, size: "720p", files: [1, 2] })).toBe(1);
  expect(of({ seconds: 4, size: "720p" })).toBe(0.5);
  // with no length said, it's the longest it could be
  expect(of({})).toBe(2.4);
  const tokens = { supported_sizes: ["1280x720"], pricing_skus: { video_tokens: "0.0000047" } };
  expect(filmPrice(tokens, { seconds: 1, size: "720p", files: [] })).toBeCloseTo(0.1015, 3);
  const line = (variant, cost_usd) => ({
    billable: "output_image",
    unit: "image",
    variant,
    cost_usd,
  });
  expect(picturePrice([line("1k", 0.04), line("2k", 0.08)], { size: "1K", files: [] })).toBe(0.04);
  expect(picturePrice([line("1k", 0.04), line("2k", 0.08)], { files: [] })).toBe(0.08);
});
test("a workspace asks by its own key, never sees one, and reaches nothing of an account", async () => {
  has("fal");
  const ask = (path, o) => gate("oak", keys)(new Request(`http://door/${path}`, o)),
    who = await (await ask("makers")).text();
  expect(JSON.parse(who).map((m) => [m.id, m.yours])).toEqual([
    ["fal", true],
    ["made", false],
  ]);
  expect(who).not.toContain("key");
  // raea's own account there is for other work, and isn't for making things until raea says so
  expect((await ask("openrouter/videos/models")).status).toBe(503);
  for (const no of [
    ...[
      "fal/keys",
      "fal/queue/x",
      "fal/queue/a/%2e%2e/%2e%2e/b",
      "fal/upload/storage/files/delete",
    ],
    ...["made/v1/keys", "made/v1/ledger", "fal/models/usage"],
  ])
    expect([no, (await ask(no)).status]).toEqual([no, 404]);
  expect((await ask("fal/queue/a/b/../../../x", { method: "POST" })).status).not.toBe(200);
});
test("a key is tried before it's kept, and an address is raea's to add", async () => {
  const { change } = await import("../../sdk/keys.ts"),
    add = (it, far = false) => change(keys, { do: "put", ...it }, far);
  known = false;
  await expect(add({ id: "fal", key: "not-a-real-one" })).rejects.toThrow("doesn't know that key");
  known = true;
  expect((await add({ id: "fal", key: "abcdefgh" }))[0]).toMatchObject({ id: "fal", yours: true });
  await add({ id: "openrouter", key: "ijklmnop" });
  expect((await change(keys, { do: "first", id: "fal" }, false)).map((m) => m.id)).toEqual([
    ...["fal", "openrouter", "made"],
  ]);
  const at = "http://169.254.169.254/latest";
  await expect(add({ id: "mine", at })).rejects.toThrow("ask raea");
  await expect(add({ id: "mine", at: "file:///etc/passwd" }, true)).rejects.toThrow("an address");
  expect((await change(keys, { do: "away", id: "fal" }, false)).map((m) => m.id)).not.toContain(
    "fal",
  );
});
test("who and what it goes by brings their pictures and voice, and is said to the model", async () => {
  has("fal");
  const is = await one({ prompt: "@mara lifts @cup", with: ["@mara", "@cup"] }),
    [, body] = sent("POST fal/queue/bytedance/seedance-2.6/reference-to-video");
  // the first of each comes before the second of any
  expect(body.reference_image_urls.map((u) => u.split("/").at(-1))).toEqual([
    ...["face.png", "cup.png", "sheet.png"],
  ]);
  expect(body.reference_audio_urls).toEqual(["https://fal.media/voice.mp3"]);
  expect(body.prompt).toContain("Mara is the person in @Image1 (face) and @Image3 (sheet).");
  expect(body.prompt).toContain("The cup is the product in @Image2 (cup).");
  expect(body.prompt).toContain("Mara speaks with the voice in @Audio1.");
  expect(body.prompt).toContain("Walks fast.");
  expect(body.prompt).toEndWith("Mara lifts The cup");
  expect(is.without).toBeUndefined();
  has();
  // what there's no room for is said, and never left out in silence
  expect((await one({ with: ["@mara", "@cup"] })).without).toEqual(["mara's voice"]);
  await expect(one({ with: ["face.png", "face.png", "face.png", "@mara"] })).rejects.toThrow(
    "leaves none for Mara",
  );
  await expect(one({ with: ["@nobody"] })).rejects.toThrow("there's no identity nobody");
});
test("nobody real is gone by until somebody says they agreed", async () => {
  await expect(one({ with: ["@joe"] })).rejects.toThrow("Joe can't be gone by yet");
  put(
    "oak/identities/joe/identity.md",
    "---\nname: Joe\nkind: person\nagreed: by email, 2 May\npictures: joe.png\n---\n",
  );
  expect((await one({ with: ["@joe"] })).file).toBe("a.mp4");
});
test("a factor can name who's in it, so a cast is a matrix", async () => {
  const { loaded } = await import("../../sdk/edit/commands.ts"),
    { open } = await import("../../sdk/edit/project.ts"),
    p = open(join(oak, "cedar/raea.db"), dir);
  try {
    expect(loaded(p, { who: "mara", what: "cup", mood: "calm" }).cast).toMatchObject({
      who: { title: "Mara", kind: "person" },
      what: { title: "The cup" },
    });
    expect(loaded(p, { mood: "calm" }).cast).toEqual({});
  } finally {
    p.close();
  }
});

// the door, with somebody's program outside it
const programs = join(root, ".door/programs/oak.json");
test("a client's own program makes things with a key of its own, and no more than it may", async () => {
  delete process.env.RAEA_DOOR;
  const { serve } = await import("../../sdk/serve.ts"),
    it = serve(root, { port: 0, person: "ann" }),
    at = (path, o = {}) => fetch(new URL(path, it.url), o),
    post = (path, body, key, more = {}) =>
      at(path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(key && { authorization: `Bearer ${key}` }),
          ...more,
        },
        body: JSON.stringify(body),
      });
  try {
    const add = (name, most) =>
        post("@oak/api/programs", { do: "add", name, most }).then((r) => r.json()),
      { key } = await add("Shop", 0.7),
      other = await add("Other", 5);
    expect(key).toMatch(/^raea_oak_[0-9a-f]{48}$/);
    // it's shown once: what's kept can't be turned back into it
    expect(readFileSync(programs, "utf8")).not.toContain(key);
    expect(await (await at("@oak/api/programs")).text()).not.toContain(key.slice(9));
    const w = { model: "seedance-2.6", prompt: "She waves", request_id: "one" },
      get = (path, k = key, more = {}) =>
        at(path, { headers: { ...(k && { authorization: `Bearer ${k}` }), ...more } });
    // no key, another workspace's name on it, or a name put on by whoever asks
    for (const [k, more] of [[""], [key.replace("oak", "elm")], ["", { "x-raea-program": "shop" }]])
      expect((await get("v1/identities", k, more)).status).toBe(401);
    expect((await get("@oak/v1/identities", "", { "x-raea-program": "shop" })).status).toBe(401);
    expect((await get("@oak/files/workspace.md?x", key)).status).toBe(200); // on one's own computer all may

    expect(await (await get("v1/identities")).json()).toContainEqual(
      expect.objectContaining({ name: "@mara", kind: "person", pictures: 2, voice: true }),
    );
    expect(await (await post("v1/cost", w, key)).json()).toMatchObject({
      cost: 0.3,
      by: "made.app",
    });
    // the same asked twice at once is one, and paid for once
    const [a, b] = await Promise.all([1, 2].map(() => post("v1/generations", w, key))),
      job = await a.json();
    expect([a.status, (await b.json()).id]).toEqual([202, job.id]);
    expect(job).not.toHaveProperty("own");
    const done = await until(async () => {
      const j = await (await get(`v1/generations/${job.id}`)).json();
      return j.status !== "making" && j;
    });
    expect(done).toMatchObject({ status: "made", cost: 0.3 });
    expect(await (await get(done.file)).text()).toBe("abc");
    expect(asked.filter(([x]) => x === "POST made/v1/generations")).toHaveLength(1);
    expect(book()).toContain("~api/shop,generate seedance-2.6,0.3");
    // anything it doesn't know is said, and isn't left out
    for (const [more, says] of [
      [{ seconds: "5" }, "seconds is"],
      [{ with: "@mara" }, "with is"],
      [{ prompt: "" }, "prompt is"],
      [{ secs: 5 }, "there's no secs"],
    ]) {
      const r = await post("v1/cost", { ...w, ...more }, key);
      expect([r.status, (await r.json()).error]).toEqual([400, expect.stringContaining(says)]);
    }
    // it's nobody else's
    expect((await get(`v1/generations/${job.id}`, other.key)).status).toBe(404);
    expect((await post("v1/generations", { ...w, prompt: "Another" }, key)).status).toBe(409);
    // files are sent first, and are its own
    const file = await at("v1/media", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "image/png" },
        body: "x",
      }).then((r) => r.json()),
      using = { ...w, request_id: "two", with: [file.id, "@mara"], max_cost: 0.1 };
    expect((await post("v1/cost", using, other.key)).status).toBe(400);
    expect((await (await post("v1/generations", using, key)).json()).error).toContain("max_cost");
    const no = (x) => post("v1/generations", { ...w, request_id: x, with: [x] }, key);
    for (const x of ["../../workspace.md", "/etc/hosts", "face.png"])
      expect((await no(x)).status).toBe(400);
    // 0.3 went, and another 0.3 fits in 0.7. Of three at once one does
    const more = await Promise.all(
      ["x", "y", "z"].map((request_id) => post("v1/generations", { ...w, request_id }, key)),
    );
    expect(more.map((r) => r.status).sort()).toEqual([202, 400, 400]);
    await post("@oak/api/programs", { do: "away", name: "shop" });
    expect((await get("v1/identities")).status).toBe(401);
  } finally {
    it.stop();
    process.env.RAEA_DOOR = join(root, "d.sock");
  }
}, 60000);
test("one that was being made when raea stopped is had all the same", async () => {
  const { programmed } = await import("../../sdk/api.ts"),
    req = (method, path, body) =>
      new Request(`http://x/v1/${path}`, { method, ...(body && { body: JSON.stringify(body) }) }),
    ask = (api, method, path, body) => {
      const r = req(method, path, body);
      return api(r, new URL(r.url), path.split("/"), { name: "shop", most: 9 }).then((x) =>
        x.json(),
      );
    };
  slow = true;
  const { id } = await ask(programmed(oak), "POST", "generations", {
      model: "seedance-2.6",
      prompt: "x",
    }),
    file = join(oak, ".made", `${id}.json`);
  await until(() => JSON.parse(readFileSync(file, "utf8")).own.going);
  // another raea, which knows of it only what's written down
  slow = false;
  const next = programmed(oak);
  expect((await ask(next, "GET", `generations/${id}`)).status).toBe("making");
  expect(
    await until(async () => {
      const j = await ask(next, "GET", `generations/${id}`);
      return j.status === "made" && j;
    }),
  ).toMatchObject({ cost: 0.3 });
  expect(asked.filter(([x]) => x === "POST made/v1/generations")).toHaveLength(1);
});
