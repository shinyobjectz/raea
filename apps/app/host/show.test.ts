// host/show.ts: `raea show` from a session outside raea, as the item it is in the project it's for (Shane 11-09: shown
// in the raea app, not Preview, and interactive).
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"

const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-show-"))
// the page's media and the inboxes, in the test's own folder (paths.ts reads RAEA_FEED_MEDIA when it loads)
vi.stubEnv("RAEA_FEED_MEDIA", path.join(tmp, "media"))
vi.stubEnv("RAEA_INBOX_DIR", path.join(tmp, "inbox"))
const { placeOf, show, shownSince, typeOf } = await import("./show.ts")

const film = path.join(tmp, "Studio/raea/projects/launch")
const other = path.join(tmp, "Studio/acme/projects/launch")
const places = [
  { workspace: "Raea", project: "launch", title: "Give the Time Back", dir: film },
  { workspace: "Acme", project: "launch", title: "Acme launch", dir: other },
  { workspace: "Acme", project: "summer", title: "Summer 15s", dir: path.join(tmp, "Studio/acme/projects/summer") },
]
const by = { name: "Claude Code", role: "editor", inbox: "claude-1234" }
const file = (rel: string, body = "x") => {
  const f = path.join(film, rel)
  mkdirSync(path.dirname(f), { recursive: true })
  writeFileSync(f, body)
  return f
}
const kept = () => readdirSync(path.join(film, ".raea/feed")).map((n) => JSON.parse(readFileSync(path.join(film, ".raea/feed", n), "utf8")) as Record<string, unknown>)

beforeAll(() => places.forEach((p) => mkdirSync(p.dir, { recursive: true })))
afterAll(() => vi.unstubAllEnvs())

describe("what the files are", () => {
  test("stills are a look (several, a sheet); one video, sound, script or .tsx is its own kind; a question is an ask", () => {
    expect(typeOf(["/a.png"], false)).toBe("look")
    expect(typeOf(["/a.png", "/b.jpg", "/c.webp"], false)).toBe("look")
    expect(typeOf(["/a.mp4"], false)).toBe("watch")
    expect(typeOf(["/a.wav"], false)).toBe("listen")
    expect(typeOf(["/spot.script.ts"], false)).toBe("read")
    expect(typeOf(["/notes.md"], false)).toBe("read")
    expect(typeOf(["/picker.tsx"], false)).toBe("tsx")
    // 3D to look around in: a model, several 3D files as a board, or one .tsx asked for as a scene
    expect(typeOf(["/mug.glb"], false)).toBe("scene")
    expect(typeOf(["/shot1.tsx", "/shot2.tsx"], false)).toBe("scene")
    expect(typeOf(["/mug.glb", "/set.tsx", "/pot.fbx"], false)).toBe("scene")
    expect(typeOf(["/set.tsx"], false, true)).toBe("scene")
    expect(() => typeOf(["/a.mp4"], false, true)).toThrow(/a scene is/)
    expect(typeOf([], true)).toBe("ask")
    expect(typeOf(["/a.png", "/b.png"], true)).toBe("ask")
  })

  test("refused, with why: nothing, a mix, a kind raea doesn't show, a question over a video", () => {
    expect(() => typeOf([], false)).toThrow(/what to show/)
    expect(() => typeOf(["/a.mp4", "/b.png"], false)).toThrow(/one file at a time/)
    expect(() => typeOf(["/a.zip"], false)).toThrow(/not a\.zip/)
    expect(() => typeOf(["/a.mp4"], true)).toThrow(/stills to pick from/)
  })
})

describe("which project", () => {
  test("the one the folder is in, the deepest; else the first file's", () => {
    expect(placeOf(places, undefined, [path.join(film, "out")]).workspace).toBe("Raea")
    expect(placeOf(places, undefined, ["/elsewhere", path.join(other, "a.png")]).workspace).toBe("Acme")
  })

  test("named by id, title or Workspace/project; two of a name ask for the workspace", () => {
    expect(placeOf(places, "summer", []).project).toBe("summer")
    expect(placeOf(places, "Summer 15s", []).project).toBe("summer")
    expect(placeOf(places, "raea/launch", []).title).toBe("Give the Time Back")
    expect(() => placeOf(places, "launch", [])).toThrow(/more than one project has the id launch: Raea\/launch, Acme\/launch/)
  })

  test("named by the app's feed id, a folder in it, or a Copy reference from the app", () => {
    expect(placeOf(places, "f-summer", []).project).toBe("summer")
    expect(placeOf(places, path.join(other, "out/a.png"), []).workspace).toBe("Acme")
    expect(placeOf(places, `raea feed item "Hero" (i-1) in project "Acme launch" (launch), workspace "Acme": ${path.join(other, ".raea/feed/i-1.json")}`, []).workspace).toBe("Acme")
    expect(placeOf(places, 'raea project "Give the Time Back" (launch) in workspace "Raea"', []).workspace).toBe("Raea")
    expect(placeOf(places, 'raea composition "Hero" in project "Acme launch" (launch), workspace "Acme"', []).workspace).toBe("Acme")
  })

  test("a title that names another project than the one the session is in: refused, asking for an id", () => {
    expect(() => placeOf(places, "Summer 15s", [path.join(film, "out")])).toThrow(/this folder is in Raea\/launch .* Pass --project with an id: Raea\/launch for this one, \w+\/summer for that one/)
    // by its id, it goes there from anywhere
    expect(placeOf(places, "summer", [path.join(film, "out")]).project).toBe("summer")
  })

  test("none: refused with the projects to pick from, by Workspace/id", () => {
    expect(() => placeOf(places, undefined, ["/elsewhere"])).toThrow(/pass --project Workspace\/id, one of: Raea\/launch \("Give the Time Back"\)/)
    expect(() => placeOf(places, "nope", [])).toThrow(/no project nope on this Mac/)
  })
})

describe("showing it", () => {
  test("a sheet of stills: one storyboard item in the project's feed, its poster's, opened by its raea:// link", async () => {
    const stills = [file("out/a.png"), file("out/b.png"), file("out/c.png")]
    const shown = await show({ files: stills, title: "Three looks", by, cwd: film }, places)
    expect(shown).toMatchObject({ kind: "item", type: "look", title: "Three looks", project: "launch", workspace: "Raea" })
    expect(shown.url).toBe(`raea://item/launch/${shown.id}`)
    expect(shown.inbox).toBe(path.join(tmp, "inbox", "claude-1234.jsonl"))
    const item = kept().find((i) => i.id === shown.id)!
    expect(item).toMatchObject({ type: "look", project: "launch", status: "posted", by, component: { template: "storyboard" } })
    expect((item.media as { path: string }[]).map((m) => m.path)).toEqual(["renders/claude-1234-a.png", "renders/claude-1234-b.png", "renders/claude-1234-c.png"])
    // the stills are copied where the page serves them
    expect(readdirSync(path.join(tmp, "media/renders"))).toEqual(expect.arrayContaining(["claude-1234-a.png", "claude-1234-b.png"]))
  })

  test("a next version goes to the project of the item it replaces, from any folder; a named project still wins", async () => {
    const first = await show({ files: [file("out/v1.png")], by, cwd: film }, places)
    const elsewhere = mkdtempSync(path.join(os.tmpdir(), "raea-show-elsewhere-"))
    const next = await show({ files: [file("out/v2.png")], replaces: first.id, by, cwd: elsewhere }, places)
    expect(next).toMatchObject({ project: "launch", workspace: "Raea" })
    expect(kept().find((i) => i.id === next.id)).toMatchObject({ replaces: first.id })
    await expect(show({ files: [file("out/v3.png")], replaces: first.id, by, project: "summer", cwd: elsewhere }, places)).resolves.toMatchObject({ project: "summer" })
  })

  test("a question: an ask card whose choices are the person's to pick, with stills as their frames", async () => {
    const shown = await show({ question: "Which look?", files: [file("out/warm.png"), file("out/cool.png")], choices: ["Warm", "Cool"], by, project: "Raea/launch" }, places)
    const item = kept().find((i) => i.id === shown.id)!
    expect(item).toMatchObject({ type: "ask", title: "Which look?", by, questions: [{ key: "q1", ask: "Which look?", options: ["Warm", "Cool"], guess: "Warm" }] })
    expect((item.questions as { images: Record<string, string> }[])[0].images.Cool).toMatch(/^renders\/claude-1234-cool/)
    await expect(show({ question: "Which?", choices: ["Only"], by, project: "Raea/launch" }, places)).rejects.toThrow(/two or more choices/)
    await expect(show({ question: "Which?", files: [file("out/x.png")], choices: ["A", "B"], by, project: "Raea/launch" }, places)).rejects.toThrow(/1 stills but 2 choices/)
  })

  test("a .tsx that isn't one of the project's compositions is an interactive artifact; a composition opens in its editor", async () => {
    const picker = await show({ files: [file("tools/picker.tsx", 'import { raea } from "@raea/app"\nexport default function P() { return null }\n')], ask: "Pick the end card", by, cwd: film }, places)
    expect(kept().find((i) => i.id === picker.id)).toMatchObject({ type: "artifact", ask: "Pick the end card", source: path.join(film, "tools/picker.tsx") })
    file("src/edit.tsx", "export default function Edit() { return null }\n")
    const comp = await show({ files: [path.join(film, "src/edit.tsx")], by, cwd: film }, places)
    expect(comp.kind).toBe("composition")
    expect(comp.url).toMatch(/^raea:\/\/composition\/launch\//)
  })

  test("refused: no poster, an inbox that isn't a name, a relative path", async () => {
    await expect(show({ files: [file("out/a.png")], cwd: film }, places)).rejects.toThrow(/by\.name/)
    await expect(show({ files: [file("out/a.png")], by: { name: "x", inbox: "../etc" }, cwd: film }, places)).rejects.toThrow(/by\.inbox/)
    await expect(show({ files: ["out/a.png"], by, cwd: film }, places)).rejects.toThrow(/isn't an absolute path/)
  })
})

describe("labels on what's shown (raea docs/callouts.feature CO2b, CO2c)", () => {
  test("--label PLACE TAG and its --detail: on the item, each place read", async () => {
    const sheet = file("out/three.png")
    const shown = await show({ files: [sheet], title: "Three cuts", by, cwd: film, labels: [{ place: "0,0,.5,1", text: "v1, hook first" }, { place: ".5,0,1,1", text: "v2", detail: "Opens on the product." }] }, places)
    const item = kept().find((i) => i.id === shown.id)!
    expect(item.labels).toEqual([
      { text: "v1, hook first", box: [0, 0, 0.5, 1] },
      { text: "v2", detail: "Opens on the product.", box: [0.5, 0, 1, 1] },
    ])
  })

  test("a place that isn't one is refused, naming it, and nothing is posted", async () => {
    const before = kept().length
    await expect(show({ files: [file("out/bad.png")], by, cwd: film, labels: [{ place: "left", text: "v1" }] }, places)).rejects.toThrow(/--label "left" isn't a place/)
    expect(kept().length).toBe(before)
  })

  test("a contact sheet's labels come with it from beside it", async () => {
    const sheet = file("out/sheet.png")
    writeFileSync(path.join(film, "out/sheet.labels.json"), JSON.stringify({ labels: [{ text: "0:01.5", box: [0, 0, 0.25, 0.5] }, { text: "0:04.5", box: [0.25, 0, 0.5, 0.5] }] }))
    const shown = await show({ files: [sheet], by, cwd: film }, places)
    expect((kept().find((i) => i.id === shown.id)!.labels as { text: string }[]).map((l) => l.text)).toEqual(["0:01.5", "0:04.5"])
  })
})

describe("several questions, previewed, in one item (Shane 11-10)", () => {
  test("each question and each choice may carry a still, a sound or a read; all in one ask item, its poster's", async () => {
    // the sound's length comes from raea ffprobe: a stand-in that answers 2.5 s
    const bin = file("bin/raea", "#!/bin/sh\necho 2.5\n")
    chmodSync(bin, 0o755)
    vi.stubEnv("RAEA_BIN", bin)
    const shown = await show({
      title: "Orientation: three picks",
      by,
      cwd: film,
      questions: [
        { ask: "Which narrator?", choices: [{ label: "Henry", preview: file("media/henry.mp3") }, { label: "Measured", preview: file("media/measured.mp3") }] },
        { ask: "Which look?", choices: [{ label: "Warm", preview: file("out/w.png") }, { label: "Cool", preview: file("out/c.png") }] },
        { ask: "Graybox it?", choices: ["Yes", "Not yet"], preview: file("script.md", "# Script\n\nHello, agent.") },
      ],
    }, places)
    expect(shown).toMatchObject({ kind: "item", type: "ask", title: "Orientation: three picks", project: "launch" })
    const item = kept().find((i) => i.id === shown.id)! as { questions: Record<string, any>[] }
    expect(item.questions.map((q) => [q.key, q.ask, q.options, q.guess])).toEqual([
      ["q1", "Which narrator?", ["Henry", "Measured"], "Henry"],
      ["q2", "Which look?", ["Warm", "Cool"], "Warm"],
      ["q3", "Graybox it?", ["Yes", "Not yet"], "Yes"],
    ])
    expect(item.questions[0].previews.Henry).toMatchObject({ kind: "sound", duration: 2.5, name: "henry.mp3" })
    expect(item.questions[0].previews.Henry.media).toMatch(/^renders\/claude-1234-henry/)
    // stills are previews and, all of a question's being stills, its frames as before
    expect(item.questions[1].previews.Cool).toMatchObject({ kind: "still" })
    expect(item.questions[1].images.Cool).toBe(item.questions[1].previews.Cool.media)
    expect(item.questions[2]).toMatchObject({ preview: { kind: "read", text: "# Script\n\nHello, agent.", name: "script.md" } })
    expect(item.questions[2].previews).toBeUndefined()
  })

  test("refused, with why: one choice, two of a name, a preview that isn't a file raea shows, files beside questions", async () => {
    const q = (choices: unknown[]) => show({ by, project: "Raea/launch", questions: [{ ask: "Which?", choices }] }, places)
    await expect(q(["Only"])).rejects.toThrow(/"Which\?" needs two or more choices/)
    await expect(q(["A", "A"])).rejects.toThrow(/two choices called the same/)
    await expect(q([{ label: "A", preview: file("x.zip") }, "B"])).rejects.toThrow(/a preview is a still, a video, a sound/)
    await expect(q([{ label: "A", preview: "/nowhere/a.png" }, "B"])).rejects.toThrow(/isn't an absolute path/)
    await expect(show({ by, project: "Raea/launch", files: [file("out/z.png")], questions: [{ ask: "Q", choices: ["A", "B"] }] }, places)).rejects.toThrow(/without --question's files/)
  })
})

describe("what's been shown, for the page to find quietly (Shane 11-10: the window stays where the person is)", () => {
  test("a page that never asked learns the seq; after it, each show since; a since past the host's counts from nothing", async () => {
    const start = shownSince(undefined)
    expect(start.shown).toEqual([])
    const a = await show({ files: [file("out/q1.png")], title: "First", by, cwd: film }, places)
    const b = await show({ files: [file("out/q2.png")], title: "Second", by, cwd: film }, places)
    const next = shownSince(start.seq)
    expect(next.shown.map((s) => [s.id, s.title, s.project, s.by])).toEqual([[a.id, "First", "launch", "Claude Code"], [b.id, "Second", "launch", "Claude Code"]])
    expect(shownSince(next.seq).shown).toEqual([])
    expect(shownSince(next.seq + 50).shown.length).toBeGreaterThanOrEqual(2)
  })
})
