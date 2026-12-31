// A workflow: what can be asked for, the steps it goes through, whose turn it is, and what holds it up.
import assert from "node:assert/strict";
import { statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { command } from "../../sdk/edit/commands.ts";
import { follow, open, page } from "../../sdk/edit/project.ts";
import { videosOf } from "../../sdk/edit/review.ts";
import { asked } from "../../sdk/edit/form.ts";
import { SAY } from "../../sdk/edit/say.ts";
import { carry, faults, flow, moved, undone } from "../../sdk/edit/steps.ts";
import { IDEATE, named, tree } from "../../ui/tree.ts";
import { clear, folder } from "./clear.mjs";

const { root, put } = folder("steps"),
  at = join(root, "garden/spring"),
  /** What this says of a project, whose space's file is open only while it does. */
  told = async (dir, says) => {
    const p = open(join(dir, "../raea.db"), dir);
    try {
      return await says(p);
    } finally {
      p.close();
    }
  };
after(() => clear(root));
put(
  "workflow/products/talk.md",
  `---
name: Talking video
group: Video
makes: Somebody talking to camera
path: [film, look, client, sizes]
differs: [opening, body]
---
Sound like a person.

## Form
- What should they say? (long, needed): In your words
- Footage (files, needed)
- First size (9:16 | 1:1, usually 9:16)
- Due (date)

## What it never does
Shout.
`,
);
put("workflow/products/still.md", "---\nname: Picture\npath: [draw, look]\n---\n");
put(
  "workflow/steps/film.md",
  "---\nname: Edit it\nsays: Editing\nskills: [cutting]\n---\nMake one size first.\n",
);
put("workflow/steps/draw.md", "---\nname: Draw it\n---\n");
put("workflow/steps/look.md", "---\nname: Look at it\nby: ann\nsays: Ready to look at\n---\n");
put("workflow/steps/client.md", "---\nname: Client\nby: client\nsays: With the client\n---\n");
put("workflow/steps/sizes.md", "---\nname: Make the sizes\n---\nEvery other size.\n");
put("skills/cutting.md", "---\nname: Cutting\n---\nCut in the pauses.\n");
put("skills/manners.md", "---\nname: Manners\n---\nBe kind.\n");
put("garden/space.md", "---\nname: Garden\n---\n");
put("garden/spring/brief.md", "---\nname: Spring\nproduct: talk\n---\nTell them it's spring.\n");
open(join(root, "garden/raea.db"), at).close();
const ask = (name, args = [], person) => command(name, args, person ? { person } : {}, at),
  carried = () => told(at, carry);

test("a product's form is a list in its page, and the rest of the page is what raea is told", () => {
  const [, talk] = flow(root).products;
  assert.deepEqual(
    talk.form.map(({ name, kind, of, needed, usual }) => [name, kind, of.length, needed, usual]),
    [
      ["What should they say?", "long", 0, true, undefined],
      ["Footage", "files", 0, true, undefined],
      ["First size", "one", 2, false, "9:16"],
      ["Due", "date", 0, false, undefined],
    ],
  );
  assert.equal(talk.text, "Sound like a person.\n\n## What it never does\nShout.");
});

test("raea is told its own part, and only the skills that part names or nobody does", async () => {
  const says = SAY.brief(await ask("brief"));
  assert.match(says, /## What it is\nSound like a person/);
  assert.match(
    says,
    /## Your part of it now: Edit it\nMake one size first\.\n\nAfter this: Look at it\./,
  );
  assert.match(says, /Cut in the pauses/);
  assert.match(says, /Be kind/);
});

test("a question holds the work until a person answers it", async () => {
  const { edits } = await ask("ask", ["Which", "shop?"]);
  assert.equal(await carried(), false);
  assert.equal((await ask("stage")).at, "film");
  await assert.rejects(ask("step", [], "ann"), /a question isn't answered/);
  await ask("answer", [`${edits[0].id}`, "The one by the river"], "ann");
  assert.match(
    SAY.brief(await ask("brief")),
    /asked: "Which shop\?"\n +ann: "The one by the river"/,
  );
});

test("a question is one short one, and answering whose posts to look at has the space watch them", async () => {
  await assert.rejects(ask("ask", ["Who?", "And when?"]), /one question to a raea ask/);
  await assert.rejects(ask("ask", ["a".repeat(141)]), /that's 141/);
  await assert.rejects(
    command("ask", ["Whose posts?"], { accounts: true, pick: ["Oak"] }, at),
    /each --pick is a link/,
  );
  const { edits } = await command(
    "ask",
    ["Whose posts?"],
    { accounts: true, pick: ["https://oak.example", "https://elm.example"], why: "None is named." },
    at,
  );
  const { id, who, ...is } = (await ask("stage")).asks.at(-1);
  assert.deepEqual(is, {
    text: "Whose posts?",
    why: "None is named.",
    picks: ["https://oak.example", "https://elm.example"],
    accounts: true,
  });
  const watched = () => page(join(root, "garden/space.md")).lists.watch;
  await ask("answer", [`${edits[0].id}`, "https://oak.example, ash.example/shop"], "ann");
  assert.deepEqual(watched(), ["https://oak.example", "https://ash.example/shop"]);
  // what it's called is kept, and nobody's there twice
  follow(join(root, "garden"), ["https://oak.example"]);
  assert.equal(watched().length, 2);
  assert.equal(page(join(root, "garden/space.md")).title, "Garden");
});

test("it goes on to whoever is next, who alone hands it on", async () => {
  assert.equal(await carried(), false, "the next is a person's");
  assert.equal((await ask("stage")).at, "look");
  await assert.rejects(ask("step"), /goes on by itself/);
  await assert.rejects(ask("step", [], "bob"), /waiting for ann/);
  await ask("step", [], "ann");
  assert.equal((await ask("stage")).at, "client");
  assert.doesNotMatch(SAY.brief(await ask("brief")), /Cut in the pauses/);
  // anyone here can say what the client said
  await ask("step", [], "bob");
  assert.equal((await ask("stage")).at, "sizes");
  assert.equal(await carried(), false);
  assert.equal((await ask("stage")).at, undefined);
});

test("raea sends it another way when its step says so, tells why, and doesn't go round for ever", async () => {
  const look = (to) =>
    put(
      "workflow/steps/view.md",
      `---\nname: Watch it\n---\nWatch it through.\n\n## Goes another way when\n- It isn't what they asked for: ${to}\n- There's nothing to watch: skip\n\n## Has to be so\n- It was watched\n`,
    );
  put("workflow/products/short.md", "---\nname: Short\npath: [film, view, look]\n---\n");
  look("back");
  const step = flow(root).steps.find((s) => s.name === "view");
  assert.deepEqual(
    step.ways.map((w) => w.to),
    ["back", "skip"],
  );
  assert.equal(step.text, "Watch it through.\n\n## Has to be so\n- It was watched");
  put("garden/short/brief.md", "---\nname: Short one\nproduct: short\n---\nA short one.\n");
  const dir = join(root, "garden/short"),
    run = (name, args = [], person) => command(name, args, person ? { person } : {}, dir),
    on = (by) =>
      told(dir, async (p) => {
        const was = moved(p);
        if (by) await run("step", by);
        return [await carry(p, was), (await run("stage")).at];
      });
  assert.deepEqual(await on(), [true, "view"]);
  assert.match(
    SAY.brief(await run("brief")),
    /when:\n- It isn't what they asked for: raea step film "why"\n- There's nothing to watch: raea step look "why"/,
  );
  await assert.rejects(run("step", ["film"]), /say why/);
  await assert.rejects(run("step", ["client", "no"]), /goes on by itself/);
  assert.deepEqual(await on(["film", "It never says spring"]), [true, "film"]);
  assert.match(SAY.brief(await run("brief")), /sent here from "Watch it": It never says spring/);
  await on();
  assert.deepEqual(await on(["film", "Still not"]), [true, "film"]);
  await on();
  await assert.rejects(run("step", ["film", "Again"]), /back to film 2 times/);
  assert.deepEqual(await on(["look", "It's a picture"]), [false, "look"], "a person has it now");
  look("cinema");
  assert.ok(faults(root).includes("steps/view.md goes to cinema, and there's no steps/cinema.md"));
  look("back");
});

test("a person sends it back to any step, and an undo takes that back", async () => {
  await ask("step", ["film"], "ann");
  assert.equal((await ask("stage")).at, "film");
  await assert.rejects(ask("step", ["draw"], "ann"), /no step draw: film, look, client, sizes/);
  const last = (await ask("log")).at(-1).id;
  await ask("undo", [`${last}`], "ann");
  assert.equal((await ask("stage")).at, undefined);
});

test("one that was only described has no steps, and can still ask", async () => {
  put("garden/other/brief.md", "Anything.");
  const other = join(root, "garden/other");
  await command("ask", ["What for?"], {}, other);
  const s = await command("stage", [], {}, other);
  assert.deepEqual([s.product, s.path, s.asks.length], [undefined, [], 1]);
  await assert.rejects(
    command("step", [], { person: "ann" }, other),
    /isn't one of the workspace's products/,
  );
});

test("a brief is shown by what it asks for first", () => {
  assert.deepEqual(asked("What do they open with? Say what to try.\n\nFor gifts."), {
    head: "What do they open with?",
    more: "Say what to try.",
    rest: "For gifts.",
  });
  assert.equal(asked("## Idea\nA dog reads the news.").head, "A dog reads the news.");
  const long = "word ".repeat(60).trim();
  assert.deepEqual(asked(long), { head: "", more: "", rest: long });
  assert.equal(asked("").head, "");
});

test("a video that was copied is still there, and one that was changed isn't", () => {
  put("garden/moved/brief.md", "Anything.");
  put("garden/moved/a.mp4", "film");
  const dir = join(root, "garden/moved"),
    file = join(dir, "a.mp4"),
    p = open(join(root, "garden/raea.db"), dir),
    there = () => videosOf(p).flatMap((v) => v.versions.map((r) => r.there));
  utimesSync(file, 1000.678, 1000.678);
  const { size, mtimeMs } = statSync(file);
  const made = { head: 0, for: {}, length: 1, pictures: [], parts: [], files: {} };
  p.edit({ by: "agent", who: "raea" }, () => [
    { op: "render", file: "a.mp4", stamp: `${size} ${mtimeMs}`, ...made },
  ]);
  assert.deepEqual(there(), [true]);
  // most copies keep the time only to the second
  utimesSync(file, 1000, 1000);
  assert.deepEqual(there(), [true]);
  utimesSync(file, 1002, 1002);
  assert.deepEqual(there(), [false]);
  p.close();
});

test("the drawing puts a shared step under the products that share it, and nothing on top of anything", () => {
  const both = (name) => ({ name, title: name, text: "" }),
    product = (name, path) => ({
      ...both(name),
      ...{ group: "g", makes: "", path, form: [], differs: [] },
    }),
    step = (name, by = "raea", ways = []) => ({
      ...both(name),
      ...{ by, says: "", skills: [], ready: [], to: [], ways },
    }),
    { spots, lines, ways, groups } = tree(
      {
        products: [
          product("a", ["film", "cut", "look"]),
          product("b", ["cut", "look"]),
          product("c", ["find"]),
        ],
        steps: [
          step("film", "raea", [{ when: "There's a film", to: "skip" }]),
          step("cut"),
          step("look", "sam", [{ when: "It was filmed badly", to: "film" }]),
          step("find"),
        ],
      },
      [{ name: "monday", title: "Mondays", product: "c", every: "monday 09:00" }],
    ),
    at = (id) => spots.find((s) => s.id === id);
  assert.equal(at("cut").x, (at("product/a").x + at("product/b").x) / 2);
  assert.ok(at("cut").y > at("film").y);
  for (const s of spots)
    for (const o of spots)
      if (s !== o)
        assert.ok(
          Math.abs(s.x - o.x) >= (s.w + o.w) / 2 || s.y >= o.y + o.h || o.y >= s.y + s.h,
          `${s.id} on ${o.id}`,
        );
  assert.deepEqual(
    lines.filter((l) => l.product === "a").map((l) => [l.from, l.to]),
    [
      ["in", "product/a"],
      ["product/a", "film"],
      ["film", "cut"],
      ["cut", "look"],
    ],
  );
  // what starts one by itself is on its own card, and everything that's asked for comes straight down
  assert.deepEqual(
    spots.filter((s) => s.rows.some((r) => r.id === "start/monday")).map((s) => s.id),
    ["product/c"],
  );
  for (const l of lines.filter((l) => l.from === "in"))
    assert.match(l.d, new RegExp(`^M${at(l.to).x} [\\d.]+L${at(l.to).x} [\\d.]+L${at(l.to).x} `));
  assert.deepEqual(
    ways.map((w) => [w.from, w.to, w.on]),
    [
      ["film", "cut", ["a"]],
      // only the product that was filmed can go back to that
      ["look", "film", ["a"]],
      ["look", "cut", ["b", "a"]],
    ],
  );
  assert.deepEqual(
    at("look").rows.map((r) => r.kind),
    ["back", "back", "on"],
  );
  assert.ok(at("look").rows.every((r) => r.y + r.h <= at("look").h));
  assert.deepEqual(
    groups.map((g) => g.name),
    ["Ask for any of these", "g"],
  );
  const all = { spots, lines };
  assert.equal(named(all, IDEATE).says, "Ideate");
  assert.equal(named(all, "start/monday").is, "starts/monday.md");
  assert.equal(named(all, "way/look/0").is, "steps/look.md: It was filmed badly");
  assert.equal(named(all, "line/film/cut").says, "film to cut");
});

test("a report is handed in, commented on and approved like a video", async () => {
  const dir = join(root, "hand/in"),
    sam = { person: "sam" };
  put("hand/space.md", "---\nname: Hand\n---\n");
  put("hand/in/brief.md", "---\nname: In\n---\nFind out.\n");
  put("hand/in/report.md", "# It works\n");
  const { id } = await command("made", ["report.md"], {}, dir),
    stands = () => told(dir, (p) => videosOf(p)[0].standing),
    not = () => told(dir, (p) => undone(p, 0));
  assert.equal(await stands(), "review");
  assert.equal(await not(), undefined);
  put("hand/in/report.md", "# It works well\n");
  assert.match(await not(), /handed in as it is now/);
  await command("ask", ["For whom?"], {}, dir);
  assert.equal(await not(), undefined, "a question is an end too");
  await command("undo", [`${(await command("log", [], {}, dir)).at(-1).id}`], sam, dir);
  put("hand/in/report.md", "# It works\n");
  await command("approve", [`r${id}`], sam, dir);
  assert.equal(await stands(), "approved");
  await command("note", ["0", "Say which posts"], { ...sam, on: `r${id}` }, dir);
  assert.equal(await stands(), "changes");
  assert.equal(await not(), "1 note isn't answered");
  await assert.rejects(command("made", ["cut.mp4"], {}, dir), /rendered/);
});
