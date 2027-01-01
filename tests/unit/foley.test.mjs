// A direction, a recording and a picture can each be used on their own. No model
// downloads or paid services, even when the test machine has a generator installed.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { clear, folder, until } from "./clear.mjs";
import { CHROME, chrome } from "./chrome.ts";
import { ffmpeg } from "../../sdk/ffmpeg.ts";

const { root, put } = folder("foley"),
  cli = fileURLToPath(new URL("../../sdk/cli.mjs", import.meta.url)),
  at = (name) => join(root, name),
  call = async (args, runner = "") => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [cli, "foley", ...args, "--json"],
      {
        cwd: root,
        env: { ...process.env, RAEA_SA3: runner, RAEA_MODELS: at("no-models") },
      },
    );
    return JSON.parse(stdout);
  };

before(async () => {
  const x = new Float32Array(48000);
  // A short sound with a later, louder peak.
  for (let i = 0; i < 2000; i++) x[i + 14000] = (1 + i / 2000) * 0.24;
  await ffmpeg(
    ["-f", "f32le", "-ar", "48000", "-ac", "1", "-i", "-", at("hit.wav")],
    new Uint8Array(x.buffer),
  );
  await ffmpeg(["-f", "lavfi", "-i", "anullsrc=r=48000", "-t", "0.2", at("blank.wav")]);
});
after(() => clear(root));

test("texture fitting is optional and silence leaves the other takes usable", async () => {
  const { takes } = await call(["hit.wav", "blank.wav", "--texture"]);
  assert.ok(takes[0].texture.bands.length > 0);
  assert.equal(takes[1].texture, undefined);
  assert.equal((await call(["hit.wav"])).takes[0].texture, undefined);
});

test("recorded fragments are opt-in for both takes and references", async () => {
  const { takes, reference } = await call([
    "hit.wav",
    "blank.wav",
    "--with",
    "hit.wav",
    "--fragments",
  ]);
  assert.ok(takes[0].material.fragments.pieces.length > 0);
  assert.deepEqual(takes[0].material, reference.material);
  assert.equal(takes[1].material, undefined);
  const contacts = await call(["hit.wav", "--contacts"]);
  const bank = contacts.takes[0].material.fragments;
  assert.equal(bank.contact, true);
  assert.equal(bank.pieces.length, 1);
  assert.equal(bank.pieces[0].at, 14000);
  assert.equal(contacts.takes[0].material.texture, undefined);
});
test("audition the new gesture and export it separately from the original", {
  skip: !CHROME,
}, async () => {
  const data = await call(["hit.wav", "--fragments", "--out", "gesture"]);
  const tab = await chrome(pathToFileURL(at("gesture/listen.html")).href);
  try {
    await until(() => tab.run('!!document.querySelector("article nav:nth-of-type(2) button")'));
    await tab.run('document.querySelector("article nav:nth-of-type(2) button").click()');
    await until(() => tab.run("!!sound?.buffer"));
    assert.deepEqual(
      await tab.run(
        "[sound.buffer.duration,sound.buffer.numberOfChannels,sound.buffer.getChannelData(0).some(x=>x!==0)]",
      ),
      [3, 1, true],
    );
    assert.deepEqual(
      await tab.run(
        'JSON.parse(decodeURIComponent(document.querySelector("article nav:nth-of-type(2) a").href.split(",")[1]))',
      ),
      data.takes[0].material,
    );
    await tab.run('document.querySelector("article nav button").click()');
    await until(() => tab.run("sound?.buffer.numberOfChannels===2"));
  } finally {
    await tab.close();
  }
});
test("a material can come from a take or reference and never needs a generator", async () => {
  const data = await call(["hit.wav", "blank.wav", "--with", "hit.wav", "--material"]);
  assert.ok(data.takes[0].material.texture.bands.length > 0);
  assert.equal(data.takes[0].material.fragments, undefined);
  assert.deepEqual(data.takes[0].material, data.reference.material);
  assert.equal(data.takes[0].texture, undefined);
  assert.equal(data.takes[1].material, undefined);
  assert.equal(data.generation, undefined);
  assert.equal((await call(["hit.wav"])).takes[0].material, undefined);
});

test("an arbitrary direction works alone and never starts the generator", async () => {
  const note = "Pretend the object is made of rain.";
  const data = await call(["--note", note, "--set", "feeling=playful", "--set", "inner world=a=b"]);
  assert.deepEqual(data.direction, { note, tags: { feeling: "playful", "inner world": "a=b" } });
  assert.match(data.prompt, /playful/);
  assert.match(data.prompt, /a=b/);
  assert.equal(data.folder, undefined);
  assert.deepEqual(data.takes, []);
  assert.deepEqual(data.notes, []);
  assert.ok(!existsSync(at("raea.db")));
});

test("arbitrary sounds, silence, and a manual mark survive missing models and an unreadable take", async () => {
  const note = "A shiny bell </script><script>throw 1</script>";
  const data = await call([
    "--note",
    note,
    "--at",
    "0:01.25",
    "missing.wav",
    "hit.wav",
    "blank.wav",
    "--out",
    "sheet",
  ]);
  assert.deepEqual(data.events, [{ kind: "mark", at: 60000 }]);
  assert.equal(data.takes.length, 2);
  const [hit, silent] = data.takes;
  assert.equal(hit.src, "../hit.wav");
  assert.equal(hit.accent, 14000);
  assert.ok(hit.peakAt > 15500);
  assert.deepEqual(hit.attacks, [14000]);
  assert.equal(silent.peakDb, null);
  assert.equal(silent.accent, 0);
  assert.deepEqual(silent.attacks, []);
  assert.ok(data.notes.some((n) => n.includes("YAMNet")));
  assert.ok(data.notes.some((n) => n.includes("missing.wav")));
  const html = readFileSync(at("sheet/listen.html"), "utf8");
  assert.ok(!html.includes(note));
  assert.match(html, /\\u003c\/script>/);
  const kept = JSON.parse(readFileSync(at("sheet/foley.json"), "utf8"));
  assert.deepEqual(kept.takes, data.takes);
  assert.equal(kept.direction.note, note);
  assert.ok(!kept.pcm);
  const again = await call(["--out", "sheet", "hit.wav"]);
  assert.notEqual(data.folder, again.folder);
  assert.equal(readFileSync(at("sheet/listen.html"), "utf8"), html);
});

test("no generator or picture still leaves the supplied sound usable", async () => {
  const data = await call(
    ["hit.wav", "--on", "missing.mp4", "--takes", "2", "--story", "missing.db", "--work", "court"],
    "missing-generator",
  );
  assert.equal(data.takes.length, 1);
  assert.equal(data.takes[0].accent, 14000);
  assert.ok(data.notes.some((n) => n.includes("generator")));
  assert.ok(data.notes.some((n) => n.includes("Picture")));
  assert.ok(data.notes.some((n) => n.includes("missing.db")));
  assert.ok(!existsSync(at("missing.db")));
});

test("StoryDB keeps conflicting interpretations, shifts and links apart from timing and the prompt", async () => {
  const file = at("story.db"),
    db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE view(id, work, kind, who, line);
    CREATE TABLE beat(id, view, n, start, stop, shift_from, shift_to, energy, material);
    CREATE TABLE link(beat, serves, how);
    INSERT INTO view VALUES (1,'film','planned','author','Anticipation'), (2,'film','read','viewer','Relief'), (3,'other','read','viewer','Elsewhere');
    INSERT INTO beat VALUES (11,1,1,0,1.25,'rest','tense',0.3,'dribble'),
      (12,1,2,1.25,3,'tense','afraid',0.9,'silence'), (21,2,1,0,2,'tense','calm',0.2,'a pause');
    INSERT INTO link VALUES (12,11,'breaks');`);
  db.close();
  const before = readFileSync(file);
  put(
    "together.json",
    JSON.stringify({
      line: "A third view",
      moments: [{ start: 1, stop: 3, says: "Again?", waiting: "Will it stop?" }],
    }),
  );
  const data = await call([
    "hit.wav",
    "--note",
    "a tiny squeak",
    "--story",
    "story.db",
    "--work",
    "film",
    "--story",
    "together.json",
    "--at",
    "1.25",
  ]);
  assert.deepEqual(readFileSync(file), before);
  assert.deepEqual(data.events, [{ kind: "mark", at: 60000 }]);
  assert.equal(data.takes[0].accent, 14000);
  assert.equal(data.prompt, "a tiny squeak");
  assert.equal(data.story.length, 3);
  const [plan, read, together] = data.story;
  assert.equal(plan.kind, "planned");
  assert.deepEqual(
    plan.beats.map((b) => b.cues),
    [[], [60000]],
  );
  assert.deepEqual(plan.beats[1].links, [{ to: 1, how: "breaks" }]);
  assert.equal(read.beats[0].shift_to, "calm");
  assert.deepEqual(read.beats[0].cues, [60000]);
  assert.equal(together.beats[0].waiting, "Will it stop?");
});

test("audition at a story boundary, follow a link and move either time freely", {
  skip: !CHROME,
}, async () => {
  put(
    "plan.json",
    JSON.stringify({
      kind: "planned",
      beats: [
        { start: 0, stop: 1.25, shift_to: "waiting" },
        { start: 1.25, stop: 2, shift_to: "release", links: [{ to: 1, how: "pays off" }] },
      ],
    }),
  );
  await call(["hit.wav", "--story", "plan.json", "--at", "1.25", "--out", "audition"]);
  const tab = await chrome(pathToFileURL(at("audition/listen.html")).href);
  try {
    await until(() => tab.run('!!document.querySelector("article nav input")'));
    assert.match(await tab.run('document.querySelector("summary").textContent'), /release/);
    await tab.run('document.querySelector("article nav button").click()');
    await until(() => tab.run("!!sound?.buffer"));
    assert.match(await tab.run('get("code").textContent'), /at: 60000, accent: 14000/);
    await tab.run('document.querySelector("#story nav button").click()');
    assert.match(await tab.run('document.querySelector("summary").textContent'), /waiting/);
    await tab.run(
      'time.value=5; time.oninput(); const accent=document.querySelector("article nav input");accent.value=0.18;accent.onchange()',
    );
    assert.match(await tab.run('get("code").textContent'), /at: 240000, accent: 8640/);
  } finally {
    await tab.close();
  }
});

test("vary a reference, keep the original and retain successful seeds after a failed one", {
  skip: process.platform === "win32",
}, async () => {
  const runner = put(
    "sa3",
    `#!/usr/bin/env bun
import {copyFileSync, readFileSync, writeFileSync} from "node:fs";
const flag=k=>process.argv[process.argv.indexOf("--"+k)+1], seed=flag("seed");
const reference=flag("init-audio");
if(seed==="43")throw Error("skip this one");
writeFileSync(seed+".json",JSON.stringify({rate:readFileSync(reference).readUInt32LE(24),prompt:flag("prompt"),noise:flag("init-noise-level"),seconds:flag("seconds")}));
copyFileSync(reference,flag("out"));
`,
  );
  chmodSync(runner, 0o755);
  const data = await call(
    [
      "--with",
      "hit.wav",
      "--set",
      "object=paper",
      "--takes",
      "3",
      "--seed",
      "42",
      "--seconds",
      "1.2",
      "--noise",
      "0.3",
      "--out",
      "batch",
    ],
    runner,
  );
  assert.deepEqual(
    data.takes.map((t) => t.seed),
    [42, 44],
  );
  assert.equal(data.reference.src, "../hit.wav");
  assert.ok(data.notes.some((n) => n.includes("43")));
  for (const { seed, src } of data.takes) {
    assert.ok(existsSync(join(data.folder, src)));
    assert.deepEqual(JSON.parse(readFileSync(at(seed + ".json"), "utf8")), {
      rate: 44100,
      prompt: data.prompt,
      noise: "0.3",
      seconds: "1.2",
    });
  }
});

test("the included kit needs no downloads and supports replay outside the SDK", async () => {
  const list = await call(["--list"]);
  assert.ok(list.some((s) => s.name === "Ceramic foot" && s.variants > 1));
  const data = await call([
    "--takes",
    "2",
    "--note",
    "ceramic cup",
    "--at",
    "0.42",
    "--out",
    "included",
  ]);
  assert.equal(data.palette.file, "builtin");
  assert.equal(data.takes.length, 2, data.notes.join("\n"));
  assert.match(readFileSync(at("included/CREDITS.txt"), "utf8"), /365 Sound Actions/);
  const replay = await call(["--replay", "included/foley.json", "--out", "again"]);
  assert.deepEqual(
    readFileSync(at("included/" + data.takes[0].src)),
    readFileSync(at("again/" + replay.takes[0].src)),
  );
});

test("add named sounds and whole folders without rebuilding a bank, replay after adding cuts", async () => {
  put("extras/switch.wav", readFileSync(at("hit.wav")));
  put("extras/unrelated.flac", "unused files should never have to decode");
  const entry = {
    files: ["../hit.wav"],
    credit: "Studio field recording",
    tags: ["lever", "metal"],
    attack: 14000 / 48000,
  };
  const index = (map) => put("custom/props.json", JSON.stringify(map));
  index({ Lever: entry });
  const libraries = ["--library", "extras", "--library", "custom/props.json"];
  const list = await call(["--list", ...libraries]);
  for (const name of ["switch", "Lever", "Ceramic foot"])
    assert.ok(list.some((s) => s.name === name));
  const take = await call([
    ...libraries,
    "--set",
    "sound=Lever",
    "--set",
    "scene=solo",
    "--at",
    "0.5",
    "--seed",
    "5",
    "--out",
    "own",
  ]);
  assert.equal(take.takes[0]?.plan.name, "Lever", take.notes.join("\n"));
  assert.ok(Math.abs(take.takes[0].accent - 24000) < 2400);
  assert.match(readFileSync(at("own/CREDITS.txt"), "utf8"), /Studio field recording/);
  index({ Other: ["../blank.wav"], Lever: entry });
  const again = await call([...libraries, "--replay", "own/foley.json", "--out", "added"]);
  assert.deepEqual(
    readFileSync(at("own/" + take.takes[0].src)),
    readFileSync(at("added/" + again.takes[0].src)),
  );
});
