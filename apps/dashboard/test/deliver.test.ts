// What a project is delivering, as the project view reads it (board-simple/deliver.js), on a studio's pet-care project
// project as it stood on 11-28: round 1 ten files in four sizes (a1_int1_v1_9x16.mp4 ...), round 2 seven 9:16 cuts named
// by the convention in three groups the agent gave.
import { expect, test } from "bun:test"
import { conceptTitle, informationalOnly, deliveryOf, partsOf, tagOf } from "../deliver.js"

const vid = (name: string) => ({ src: `/f/ag/${name}`, name, kind: "video" })
const r1 = ["a1_int1_v1_9x16", "a1_int1_v1_4x5", "a1_int1_v1_1x1", "a1_int1_v1_16x9", "a1_int1_v2_9x16", "a1_int1_v2_4x5", "a1_int1_v2_1x1", "a1_int1_v2_16x9", "a2_int2_v1_9x16", "a2_int2_v1_4x5"].map((n) => vid(`${n}.mp4`))
const r2 = [
  "mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16", "mewlington_angle1_vetbill_pickle_hookb_textresponse_v2_9x16", "mewlington_angle1_vetbill_pickle_hookc_reactiondemo_v2_9x16",
  "mewlington_angle2_dogroast_gigi_hooka_hostquestion_v2_9x16", "mewlington_angle2_dogroast_gigi_hookb_organicsoundbite_v2_9x16", "mewlington_angle2_dogroast_gigi_hookc_productdemo_v2_9x16",
  "mewlington_mashup_nycpetparents_hooka_reactionstack_v2_9x16",
].map((n) => vid(`${n}.mp4`))
const board = { groups: [{ title: "Angle 1: Last Vet Bill — Pickle (3 Hooks, 9:16)", says: "a long line", files: [0, 1, 2] }, { title: "Angle 2: Dog Interviews — Gigi (3 Hooks, 9:16)", files: [3, 4, 5] }, { title: "Cross-Angle Mashup — NYC Pet Parents (9:16)", files: [6] }] }
const plan = { step: "Strategist review", files: [{ src: "/f/ag/plan.md", name: "plan.md", kind: "text" }] }

test("the round being delivered first: its ads by the agent's concepts, plain titles, no counts or paragraphs", () => {
  const d = deliveryOf({ rounds: [plan, { step: "Client sign-off", files: r1 }, { step: "Client sign-off", files: r2, board }] })
  expect(d.head).toMatchObject({ ads: 7, sizes: ["9:16"], label: "Round 2" })
  expect(d.concepts.map((c) => c.title)).toEqual(["Angle 1: Last Vet Bill — Pickle", "Angle 2: Dog Interviews — Gigi", "Cross-Angle Mashup — NYC Pet Parents"])
  expect(d.concepts[0].ads.map((a) => a.title)).toEqual(["Hook A · Hostlines", "Hook B · Textresponse", "Hook C · Reactiondemo"])
  // one ad alone in its concept is named from its hook, not with its concept's words again
  expect(d.concepts[2].ads.map((a) => a.title)).toEqual(["Hook A · Reactionstack"])
  expect(d.concepts[0].ads[0].cover.name).toBe(r2[0].name)
  // the round before, named another way, is picked from the menu over the canvas, not a group under it; the plan stop
  // isn't a picture round
  expect(d.earlier).toEqual([])
  expect(d.head.rounds.map((r: { label: string }) => r.label)).toEqual(["Round 2", "Round 1"])
  const one = deliveryOf({ ...d.src, pick: 1 })
  expect(one.head).toMatchObject({ ads: 2, label: "Round 1", round: 1 })
})

test("without the agent's groups, concepts come from the names' shared front part", () => {
  const d = deliveryOf({ rounds: [{ step: "Client sign-off", files: r2 }] })
  expect(d.concepts.map((c) => c.title)).toEqual(["Angle 1 · Vetbill · Pickle", "Angle 2 · Dogroast · Gigi", "Mashup · Nycpetparents"])
  expect(d.concepts[0].ads.map((a) => a.title)).toEqual(["Hook A · Hostlines", "Hook B · Textresponse", "Hook C · Reactiondemo"])
  expect(d.concepts[2].ads[0].title).toBe("Hook A · Reactionstack")
})

test("versions and sizes are inside an ad, never ads of their own; its cover is the newest in the round's first size", () => {
  const d = deliveryOf({ rounds: [{ step: "Concepts", files: r1 }] })
  expect(d.head.ads).toBe(2)
  const a1 = d.concepts.flatMap((c) => c.ads)[0]
  expect(a1.versions).toEqual([1, 2])
  expect(a1.sizes).toEqual(["9:16", "4:5", "1:1", "16:9"])
  expect(a1.cover.name).toBe("a1_int1_v2_9x16.mp4")
  // a version the person saw last round is inside this round's ad
  const next = deliveryOf({ rounds: [{ step: "Concepts", files: [vid("mewlington_grandma_hook1_v1_9x16.mp4")] }, { step: "Concepts", files: [vid("mewlington_grandma_hook1_v2_9x16.mp4"), vid("mewlington_grandma_hook2_v1_9x16.mp4")] }] })
  expect(next.head).toMatchObject({ ads: 2, label: "Round 2" })
  expect(next.concepts[0].ads[0].versions).toEqual([1, 2])
  expect(next.earlier).toEqual([])
})

test("delivered: what it delivered is the round, every stop before it a round to pick", () => {
  const d = deliveryOf({ rounds: [{ step: "Client sign-off", files: r2 }], delivered: r2.slice(0, 2) })
  expect(d.head).toMatchObject({ ads: 2, label: "Delivered" })
  expect(d.head.rounds.map((r: { label: string }) => r.label)).toEqual(["Delivered", "Round 1"])
  expect(d.concepts[0].ads[0].versions).toEqual([2])
  // the cuts it showed and didn't deliver are in the round they came from
  expect(deliveryOf({ ...d.src, pick: 1 }).head).toMatchObject({ ads: 7, label: "Round 1" })
  expect(deliveryOf({ ...d.src, pick: "delivered" }).head.label).toBe("Delivered")
})

// 11-30, a project's round 4: the stop linked a contact sheet beside each cut, and a sheet the agent's groups didn't list
// showed as an ad "Hook A · Hostlines · Sheet" under "Others"
test("a contact sheet is a finish of its ad, never an ad of its own, and the ad's video is its cover", () => {
  const sheet = (name: string) => ({ src: `/f/ag/${name}`, name, kind: "image" })
  const files = [vid(`${r2[0].name}`), sheet(r2[0].name.replace(".mp4", ".sheet.jpg")), vid(r2[1].name)]
  const d = deliveryOf({ rounds: [{ step: "Client sign-off", files, board: { groups: [{ title: "Angle 1", files: [0, 2] }] } }] })
  expect(d.concepts.map((c) => c.title)).toEqual(["Angle 1"])
  expect(d.concepts[0].ads.map((a) => a.title)).toEqual(["Hook A · Hostlines", "Hook B · Textresponse"])
  expect(d.concepts[0].ads[0].cover.kind).toBe("video")
  expect(d.concepts[0].ads[0].files).toHaveLength(2)
})

test("rounds are counted at the step it keeps stopping at; a stop at another step is called by its step", () => {
  const stills = { step: "Strategist review: Approve the plan", files: [{ src: "/f/ag/board.jpg", name: "board.jpg", kind: "image" }] }
  const d = deliveryOf({ rounds: [stills, { step: "Client sign-off: Approve", files: r1 }, { step: "Client sign-off: Approve", files: r2, board }] })
  expect(d.head.rounds.map((r: { label: string }) => r.label)).toEqual(["Round 2", "Round 1", "Strategist review"])
  expect(d.head.label).toBe("Round 2")
})

test("files named any old way are each an ad, by their own names; nothing to see is nothing", () => {
  const d = deliveryOf({ rounds: [{ step: "Concepts", files: [vid("Final cut.mp4"), { src: "/f/ag/file-1", name: "", kind: "video" }] }] })
  expect(d.concepts[0].ads.map((a) => a.title)).toEqual(["Final cut", "Cut 2"])
  expect(deliveryOf({ rounds: [plan] }).head.ads).toBe(0)
})

test("words people say: Hook A, Angle 1; a group title without its counts", () => {
  expect([tagOf("hooka"), tagOf("angle1"), tagOf("alt2"), tagOf("grandma")]).toEqual(["Hook A", "Angle 1", "Alt 2", "Grandma"])
  expect(conceptTitle("Cross-Angle Mashup — NYC Pet Parents (9:16)")).toBe("Cross-Angle Mashup — NYC Pet Parents")
  expect(partsOf("mewlington_grandma_hook2_v3_9x16_master.mp4")).toEqual({ words: ["mewlington", "grandma", "hook2"], v: 3, size: "9:16", finish: "master", tagged: true })
})

test("a file shown again at a later stop is this round's, not an earlier one", () => {
  const f = (src: string, name: string) => ({ src, name, kind: "video" })
  const d = deliveryOf({ rounds: [{ step: "Final", files: [f("/f/b/file-1?sig=a", "hero.mp4")] }], delivered: [f("/f/b/file-1?sig=b", "hero.mp4")] })
  expect(d.earlier).toEqual([])
  expect(d.head.ads).toBe(1)
})

test("a name near the convention (hyphens) still has its versions inside one ad", () => {
  const f = (name: string) => ({ src: `/m/${name}`, name, kind: "video" })
  const d = deliveryOf({ rounds: [{ step: "Cuts", files: ["cut-9x16-v1.mp4", "cut-9x16-v2.mp4", "cut-9x16-v3.mp4", "teaser-v1.mp4"].map(f) }] })
  expect(d.head.ads).toBe(2)
  expect(d.concepts.flatMap((c) => c.ads).map((a) => [a.title, a.versions])).toEqual([["Cut", [1, 2, 3]], ["Teaser", [1]]])
})

test("a canvas mark reads, beside the review's comments, as its file and where on it", async () => {
  const { noteWhere } = await import("../canvasnote.js")
  expect(noteWhere({ name: "mewlington_grandma_hook1_v1_9x16.mp4", pin: { x: 0.5, y: 0.25 } })).toBe("mewlington_grandma_hook1_v1_9x16, 50% across, 25% down")
  expect(noteWhere({ name: "a.png", box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, t: 2 })).toBe("a at 2.0 s, the region 10%–40% across, 20%–60% down")
})

// 11-30, a project's round 4: the stop's first link wasn't a picture, and the agent's groups (by link, 1-7) were read against
// the pictures alone, so every group slipped one: Hook A under "Others", the mashup in Angle 2
test("the agent's groups count the stop's links, pictures or not", () => {
  const doc = { src: "/f/ag/notes.md", name: "notes.md", kind: "text" }
  const g = { groups: [{ title: "Angle 1", files: [1, 2, 3] }, { title: "Angle 2", files: [4, 5, 6] }, { title: "Mashup", files: [7] }] }
  const d = deliveryOf({ rounds: [{ step: "Client sign-off", files: [doc, ...r2], board: g }] })
  expect(d.concepts.map((c) => [c.title, c.ads.length])).toEqual([["Angle 1", 3], ["Angle 2", 3], ["Mashup", 1]])
  expect(d.concepts[0].ads.map((a) => a.title)).toEqual(["Hook A · Hostlines", "Hook B · Textresponse", "Hook C · Reactiondemo"])
})

test("an Inbox round card opens the canvas on its own round, by its stop", () => {
  const f = (n: string) => ({ src: `https://x/${n}.mp4`, name: `${n}.mp4`, kind: "video" })
  const rounds = [
    { report: 0, step: "Plan", files: [] },
    { report: 1, step: "Client sign-off", files: [f("a1")] },
    { report: 2, step: "Client sign-off", files: [f("a1")] }, // the same files again: the same round
    { report: 3, step: "Client sign-off", files: [f("a2")] },
  ]
  expect(deliveryOf({ rounds, pick: { report: 2 } }).head.label).toBe("Round 1")
  expect(deliveryOf({ rounds, pick: { report: 3 } }).head.label).toBe("Round 2")
  expect(deliveryOf({ rounds }).head.label).toBe("Round 2")
})

test("a playable is an ad, played on the canvas; its network packages are folded under it, never ads of their own", () => {
  // the stuffed-animal project's stop (12-02): the preview page, three network pages and two zips, nothing else
  const names = ["playable-preview.html", "playable-meta.html", "playable-applovin.html", "playable-unity.html", "playable-google.zip", "playable-tiktok.zip"]
  const kind = (n) => (/\.html$/.test(n) ? "playable" : "other")
  const d = deliveryOf({ rounds: [{ step: "Reopened for edits", files: names.map((n, j) => ({ src: `https://api.raea.cloud/f/dev/file-${j}`, name: n, kind: kind(n) })) }] })
  expect(d.head.ads).toBe(1)
  const ad = d.concepts[0].ads[0]
  expect(ad.cover).toMatchObject({ name: "playable-preview.html", kind: "playable" })
  expect(ad.cover.packages.map((p) => p.network)).toEqual(["meta", "applovin", "unity", "google", "tiktok"])
  // beside its video ad, both are ads
  const both = deliveryOf({ rounds: [{ step: "Final", files: [{ src: "a", name: "hollowbrisk_soothe_main_v1_9x16.mp4", kind: "video" }, { src: "b", name: "hollowbrisk_soothe_play_v1_9x16.html", kind: "playable" }] }] })
  expect(both.head.ads).toBe(2)
})

test("a shared video canvas follows the current round and leaves single cuts in the player", async () => {
  const { canBrowseCanvas } = await import("../deliver.js")
  const review = { ctx: { guest: true }, p: { status: "needs_you", reports: [{ board }] }, files: r2 }
  expect(canBrowseCanvas(review)).toBe(true)
  expect(canBrowseCanvas({ ...review, files: [r2[0]] })).toBe(false)
  expect(canBrowseCanvas({ ...review, p: { ...review.p, reports: [{ board }, {}] } })).toBe(true)
  expect(canBrowseCanvas({ ...review, p: { ...review.p, status: "done" } })).toBe(false)
  expect(canBrowseCanvas({ ...review, ctx: {}, files: [] })).toBe(true)
})

test("review layout and zip follow the current set, including delivery", async () => {
  const { videoSet } = await import("../deliver.js")
  const files = r2.map((f) => ({ ...f, src: "https://example.org/f/team/file-123" }))
  const p = { status: "needs_you", reports: [{ board }, { at: 7 }], review_url: "https://example.org/review/token" }
  expect(videoSet({ files, p })).toEqual({ canvas: false, count: files.length, zip: p.review_url + "?export=review-7" })
  expect(videoSet({ files, p: { ...p, reports: [{ at: 8, board }], downloads: false } })).toMatchObject({ canvas: true, zip: null })
  expect(videoSet({ files: files.slice(0, 1), p })).toBeNull()
  expect(videoSet({ files, p: { ...p, status: "working" } })).toBeNull()
  expect(videoSet({ files: [...files, { src: "https://example.org/other.mp4" }], p }).zip).toBeNull()
  const delivered = { p: { ...p, status: "done", updated_at: 9 }, deliverables: files.map((f) => ({ ...f, kind: "video" })) }
  expect(videoSet(delivered)?.zip).toBe(p.review_url + "?export=delivery-9")
})

test("private exports require the current review, use the workspace and never put a guest link on a test", async () => {
  const { videoSet } = await import("../deliver.js")
  const { savePrivateZip } = await import("../project-mode.js")
  const p = { id: "t-test", mode: "test", private_review: true, title: "Film", status: "needs_you", reports: [{ at: 9 }], review_url: "https://example.org/review/stale" }
  const files = r2.map(f => ({ ...f, src: "https://example.org/f/team/file-123" }))
  const batch = videoSet({ files, p })
  expect(batch).toMatchObject({ privateZip: "review-9", zip: null })
  for (const other of [{ downloads: false }, { private_review: false }]) {
    expect(videoSet({ files, p: { ...p, ...other } })?.privateZip).toBeUndefined()
  }
  const saved: string[] = []
  const save = async (data: Blob, name: string) => saved.push(name, await data.text())
  for (const refusal of [new Response(null, { status: 409 }), Response.json({})]) {
    await expect(savePrivateZip(p, batch.privateZip, async () => refusal, save)).rejects.toThrow()
  }
  expect(saved).toHaveLength(0)
  await savePrivateZip(p, batch.privateZip, async (url: string) => {
    expect(url).toBe("/v1/projects/t-test?export=review-9")
    return new Response("bytes", { headers: { "content-type": "application/zip" } })
  }, save)
  expect(saved).toEqual(["Film.zip", "bytes"])
})

test("the chat and review footer replace the approval action only at the final test stop", async () => {
  const { showPrivateStop } = await import("../deliver.js")
  const buttons = { textContent: "Approve" }, hint = { hidden: true, textContent: "" }
  expect(showPrivateStop({ mode: "test" }, buttons, hint)).toBe(false)
  expect(buttons.textContent).toBe("Approve")
  expect(showPrivateStop({ mode: "test", private_review: true }, buttons, hint)).toBe(true)
  expect(buttons.textContent).toBe("Private test")
  expect(hint.hidden).toBe(false)
  expect(hint.textContent).not.toContain("approve")
})

test("informational private tests keep the feedback thread and composer together", () => {
  const p = { status: "needs_you", waiting: { decides: "ack" } }
  expect(informationalOnly(p, {})).toBe(true)
  expect(informationalOnly({ ...p, private_review: true }, {})).toBe(false)
  expect(informationalOnly(p, { guest: true })).toBe(false)
  expect(informationalOnly({ ...p, waiting: {} }, {})).toBe(false)
})

test("unverified exports have no approval and accepting scope cannot imply delivery",async()=>{
  const {exportDecision}=await import("../deliver.js")
  expect(exportDecision({waiting:{delivery_state:"missing"}})).toBe("missing")
  expect(exportDecision({waiting:{delivery_state:"scope"}})).toBe("scope")
  expect(exportDecision({waiting:{delivery_state:"review"}})).toBe("review")
  expect(exportDecision({private_review:true,waiting:{delivery_state:"scope"}})).toBe("private")
  expect(exportDecision({waiting:{}})).toBeUndefined()
})
