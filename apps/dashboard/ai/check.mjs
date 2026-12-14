// The kit in WebKit, on its gallery: each piece does what the dashboard uses it for (a message written with a command
// and a mention, a chat renamed, a party picked, a choice answered, a table sorted and charted, a thought read, a
// picture opened), with no page errors. Offline: the gallery is static files.
//   bun gallery.ts && (cd .gallery && python3 -m http.server 5180 --bind 127.0.0.1) &
//   node check.mjs http://127.0.0.1:5180/index.html [shots dir]      (playwright-core must be importable)
import { mkdirSync } from "node:fs"
const { webkit } = await import(process.env.PLAYWRIGHT ?? "playwright-core")
const [url = "http://127.0.0.1:5180/index.html", shots = ""] = process.argv.slice(2)
if (shots) mkdirSync(shots, { recursive: true })
let failed = 0
const b = await webkit.launch()
const page = await b.newPage({ viewport: { width: 900, height: 1000 } })
const errors = []
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)))
await page.goto(url)
await page.waitForSelector("[data-kit]", { timeout: 20_000 })
const kit = (n) => page.locator(`[data-kit="${n}"]`)
const said = (what) => page.evaluate((w) => (window.__kit ?? []).filter((x) => x[0] === w).map((x) => x.slice(1)), what)
const must = (c, m) => { if (!c) throw new Error(m) }
// "NOT OK", not FAIL: antsy stops a run at a FAIL line, and the checks after it would never run
const check = async (name, fn) => { try { const note = await fn(); console.log(`ok     ${name}${note ? ` (${note})` : ""}`) } catch (e) { failed++; console.log(`NOT OK ${name}: ${String(e.message).split("\n")[0]}`) } }
const shot = (n, loc) => (shots ? (loc ?? page).screenshot({ path: `${shots}/${n}.png` }) : null)

await check("nothing in the gallery is broken", async () => {
  const broken = await page.locator("[data-broken]").allTextContents()
  must(!broken.length, broken.join(" | "))
  return `${await page.locator("[data-kit]").count()} pieces`
})

await check("composer: / opens the commands, @ the workspace's things, and Send says which were used", async () => {
  const box = kit("composer").locator("textarea")
  await box.click()
  await box.pressSequentially("/")
  await kit("composer").locator('[data-testid="chat-menu"]').waitFor({ timeout: 3000 })
  must(/\/goal/.test(await kit("composer").locator('[data-testid="chat-menu"]').textContent()), "the goal command is listed")
  await shot("composer-commands", kit("composer"))
  await box.press("Enter")
  must((await box.inputValue()) === "/goal ", `picked: ${JSON.stringify(await box.inputValue())}`)
  await box.pressSequentially("the cut passes, ask @cut")
  const menu = await kit("composer").locator('[data-testid="chat-menu"]').textContent()
  must(/Cutter/.test(menu) && !/Brief/.test(menu), `the @ menu narrows to what's typed: ${menu}`)
  await box.press("Tab")
  must((await box.inputValue()) === "/goal the cut passes, ask @Cutter ", `mention: ${JSON.stringify(await box.inputValue())}`)
  // a "/" that isn't at the start opens nothing, and Shift+Enter is a new line
  await box.pressSequentially("and/or")
  must(!(await kit("composer").locator('[data-testid="chat-menu"]').count()), "a slash mid-message opens no menu")
  await box.press("Shift+Enter")
  must(!(await said("send")).length, "Shift+Enter doesn't send")
  await box.press("Enter")
  const [m] = (await said("send")).at(-1)
  must(m.text === "/goal the cut passes, ask @Cutter and/or" && String(m.commands) === "goal" && String(m.things) === "a", JSON.stringify(m))
  must((await box.inputValue()) === "", "the box is empty after Send")
  must(await kit("composer").getByRole("button", { name: "Send" }).isDisabled(), "Send is off with nothing written")
})

await check("composer: files come by the +, and go with the message", async () => {
  await kit("composer").locator('input[type="file"]').setInputFiles([{ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# notes") }])
  must(/notes\.md/.test(await kit("composer").locator('[data-testid="chat-held"]').textContent()), "the file is shown on the box")
  await kit("composer").getByRole("button", { name: "Send" }).click()
  const [m] = (await said("send")).at(-1)
  must(m.text === "" && m.files.length === 1, JSON.stringify(m))
})

await check("agent picker: opens its list and tells the page the pick", async () => {
  await kit("agent-picker").getByRole("button").click()
  await page.locator('[data-testid="agent-pick-list"]').waitFor({ timeout: 3000 })
  await shot("agent-picker")
  await page.locator('[data-testid="agent-pick-item"]', { hasText: "Reviewer" }).click()
  must(String((await said("agent")).at(-1)) === "reviewer", JSON.stringify(await said("agent")))
})

await check("party picker: agents and people with what they're doing, found by typing, picked by a press", async () => {
  await kit("party-picker").locator('[data-testid="party-open"]').click()
  await page.locator('[data-testid="party-list"]').waitFor({ timeout: 3000 })
  const rows = await page.locator('[data-testid="party-item"]').allTextContents()
  must(rows.length === 5 && /Raea.*Recipe reels.*On a task 5h/.test(rows[0]) && /Reviewer.*Idle/.test(rows[1]), rows.join(" | "))
  await shot("party-picker")
  await page.keyboard.type("chlo")
  must((await page.locator('[data-testid="party-item"]').count()) === 1, "typing narrows the list")
  await page.keyboard.press("Enter")
  must(String((await said("party")).at(-1)) === "email:chloe@studio.test", JSON.stringify(await said("party")))
  // closed without a pick: Escape
  await kit("party-picker").locator('[data-testid="party-open"]').click()
  await page.locator('[data-testid="party-list"]').waitFor({ timeout: 3000 })
  await page.keyboard.press("Escape")
  await page.locator('[data-testid="party-list"]').waitFor({ state: "detached", timeout: 3000 })
})

await check("session list: by day with the pinned first, a row's menu renames, pins and archives", async () => {
  const heads = (await kit("session-list").locator("h3").allTextContents()).slice(1) // the first is the gallery's label
  must(heads[0] === "Pinned" && heads.includes("Today") && heads.includes("Yesterday") && heads.at(-1) === "Earlier", heads.join(", "))
  must((await kit("session-list").locator("[data-session-id][data-active]").getAttribute("data-session-id")) === "b", "the open chat is marked")
  const row = kit("session-list").locator('[data-session-id="c"]')
  await row.hover()
  await row.getByRole("button", { name: /^More for/ }).click()
  await page.getByRole("menuitem", { name: "Rename" }).click()
  const field = row.locator("input")
  await field.fill("Safe zones, October")
  await field.press("Enter")
  must(String((await said("rename")).at(-1)) === "c,Safe zones, October", JSON.stringify(await said("rename")))
  await row.hover()
  await row.getByRole("button", { name: /^More for/ }).click()
  await page.getByRole("menuitem", { name: "Pin" }).click()
  must(String((await said("pin")).at(-1)) === "c,true", JSON.stringify(await said("pin")))
  await row.locator("button").first().click()
  must(String((await said("select")).at(-1)) === "c", "a press opens the chat")
})

await check("away digest: what needs the person first, more on a press, a row opens its chat", async () => {
  const rows = kit("away-digest").locator("li")
  must((await rows.count()) === 4 && /Body care launch.*needs you/.test(await rows.first().textContent()), await rows.first().textContent())
  await kit("away-digest").getByRole("button", { name: "1 more" }).click()
  must((await rows.count()) === 5, "the rest show")
  await rows.nth(1).locator("button").click()
  must((await said("away")).at(-1)[0].id === "2", "the row's chat is opened")
})

await check("a toast when a chat ends, with Open", async () => {
  await kit("finished-toast").locator('[data-testid="toast-fire"]').click()
  await page.locator("[data-sonner-toast]").waitFor({ timeout: 4000 })
  must(/Body care launch needs you/.test(await page.locator("[data-sonner-toast]").textContent()), await page.locator("[data-sonner-toast]").textContent())
  await shot("toast")
})

await check("chat header: the name is renamed where it's read", async () => {
  await kit("chat-header").getByRole("button", { name: "Explore our data" }).click()
  const f = kit("chat-header").locator("input")
  await f.fill("Our data, by client")
  await f.press("Enter")
  must(String((await said("title")).at(-1)) === "Our data, by client", JSON.stringify(await said("title")))
})

await check("dock: tabs keep what's drawn, close one, close all", async () => {
  const d = kit("dock")
  must((await d.getByRole("tab").count()) === 3 && (await d.locator('[role="tabpanel"]:not([hidden])').count()) === 1, "three tabs, one shown")
  await d.getByRole("tab", { name: "Files" }).click()
  must(/Files, drawn by the page/.test(await d.locator('[role="tabpanel"]:not([hidden])').textContent()), "the pressed tab shows")
  must((await d.locator('[role="tabpanel"]').count()) === 3, "the others stay drawn")
  await d.getByRole("button", { name: "Close Skincare hooks" }).click()
  must((await d.getByRole("tab").count()) === 2, "one closed")
})

await check("a file to read: a document as it reads and as its source, code with its colours", async () => {
  const doc = kit("artifact-document")
  must((await doc.locator("h1").count()) === 1 && (await doc.locator("table").count()) === 1, "the document is drawn as it reads")
  await doc.getByRole("tab", { name: "Source" }).click()
  await doc.locator('[data-testid="kit-code"]').waitFor({ timeout: 8000 })
  must(/^# What the libraries hold/.test(await doc.locator('[data-testid="kit-code"]').innerText()), "its source")
  const code = kit("artifact-code").locator('[data-testid="kit-code"]')
  await code.waitFor({ timeout: 8000 })
  const lines = (await code.innerText()).trimEnd().split("\n")
  must(lines.length === 4 && lines[0] === "export function HookA({ title }: { title: string }) {", `its lines: ${JSON.stringify(lines)}`)
  const colours = await code.evaluate((el) => new Set([...el.querySelectorAll("span span")].map((s) => getComputedStyle(s).color)).size)
  must(colours >= 3, `${colours} colours`)
  await shot("artifact-code", kit("artifact-code"))
})

await check("setup checklist: the next step open with its button, the rest a press away", async () => {
  const c = kit("setup-checklist")
  must(/1 of 3 done/.test(await c.textContent()), "its count")
  await c.getByRole("button", { name: "Invite", exact: true }).click()
  must((await said("setup")).at(-1)[0].id === "team", "the step's action")
  await c.getByRole("button", { name: "Connect your coding agent" }).click()
  await c.getByRole("button", { name: "Copy the command" }).waitFor({ timeout: 2000 })
})

await check("run tree: every agent with where it stands, its steps open, a press folds them", async () => {
  const t = kit("run-tree")
  const text = await t.textContent()
  must(/Running 5 agents/.test(text) && /Thinking it through\s*4 thoughts, 3 links/.test(text) && /Checking the scene against the ask/.test(text) && /Workspace agent\s*didn't work/.test(text) && /Make a mood board\s*Queued/.test(text), text.slice(0, 200))
  must(!/The library search timed out/.test(text), "a closed agent keeps what it said folded")
  await t.getByRole("button", { name: /Workspace agent/ }).click()
  must(/The library search timed out/.test(await t.textContent()), "a press shows it")
  await t.getByRole("button", { name: /Scene maker/ }).click()
  must(!/Reading the brief and the ask/.test(await t.textContent()), "a press folds an open one")
})

await check("thought map: every thought and kind, one read on a press, the map narrowed to its neighbours", async () => {
  const m = kit("thought-map")
  must((await m.locator("[data-thought]").count()) === 6 && /Ideas\s*2/.test(await m.textContent()) && /Questions\s*1/.test(await m.textContent()), "six thoughts and the legend's counts")
  const at = await m.locator("[data-thought]").evaluateAll((els) => els.map((e) => { const r = e.querySelector("circle").getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)] }))
  must(new Set(at.map(String)).size === 6, `no two thoughts on one spot: ${at.join(" ")}`)
  await m.locator('[data-thought="t4"]').click()
  const read = await m.locator('[data-testid="thought-read"]').textContent()
  must(/Does the gull make a sound\?/.test(read) && /Answers\s*The gull owns the castle/.test(read) && /Pulled against by\s*People who mute their phone/.test(read), read)
  const inside = await m.locator('[data-testid="thought-read"]').evaluate((el) => { const r = el.getBoundingClientRect(), b = el.parentElement.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom })
  must(inside, "what's read of a thought is drawn inside the map")
  await shot("thought-map", m)
  await m.getByRole("tab", { name: "Nearby" }).click()
  must((await m.locator("[data-thought]").count()) === 3, "Nearby keeps the thought and what it joins")
  await m.getByRole("tab", { name: "All" }).click()
  await m.getByPlaceholder("Find a thought").fill("keeper")
  const dimmed = await m.locator("[data-thought]").evaluateAll((els) => els.filter((e) => e.getAttribute("opacity") !== "1").length)
  must(dimmed === 5, `finding one dims the other five (${dimmed})`)
})

await check("plan gate: its steps, the rest on a press, approve and notes", async () => {
  const g = kit("plan-gate")
  must((await g.locator("ol > li").count()) === 3, "the first three steps")
  await g.getByRole("button", { name: "1 more" }).click()
  must((await g.locator("ol > li").count()) === 4, "all four")
  await g.getByRole("button", { name: "Send notes" }).click()
  await g.getByRole("button", { name: "Approve the plan" }).click()
  must((await said("reject")).length === 1 && (await said("approve")).length === 1, "both tell the page")
})

await check("cited answer: its marks open their pages", async () => {
  const hrefs = await kit("cited-answer").locator(".ai-md a").evaluateAll((els) => els.map((a) => `${a.textContent}=${a.getAttribute("href")}`))
  must(hrefs.length === 3 && /^\[1\]=https:\/\/support\.google\.com/.test(hrefs[0]) && /^\[3\]=https:\/\/www\.thinkwithgoogle/.test(hrefs[2]), hrefs.join(" "))
})

await check("workflows: a switch pauses one, a press opens one", async () => {
  const w = kit("workflow-list")
  await w.getByRole("switch", { name: /Daily digest/ }).click()
  const t = (await said("toggle")).at(-1)
  must(t[0].id === "b" && t[1] === false, JSON.stringify(t))
  must((await w.getByRole("switch").count()) === 2, "one started by hand has no switch")
  await w.getByRole("button", { name: "Open" }).click()
  must((await said("open")).at(-1)[0].id === "a", "its press opens it")
})

await check("table: sorted by a column's press, copied as CSV, drawn as bars", async () => {
  const t = kit("table-result")
  const first = () => t.locator("tbody tr").first().locator("td").first().textContent()
  await t.getByRole("button", { name: "Clips" }).click()
  must((await first()) === "Inkwhorl", `largest first: ${await first()}`)
  await t.getByRole("button", { name: "Clips" }).click()
  must((await first()) === "Embertoffee", `then smallest: ${await first()}`)
  await t.getByRole("button", { name: "Client" }).click()
  must((await first()) === "Ardenquay", `by name: ${await first()}`)
  const c = kit("chart-column")
  must((await c.locator("table").count()) === 0 && (await c.locator('[role="img"]').count()) === 1, "the chart shows")
  const heights = await c.locator('[role="img"] [title^="Inkwhorl"]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
  must(heights[0] > heights[1] && heights[1] > heights[2] && heights[2] > 0, `bars to scale: ${heights}`)
  await c.getByRole("tab", { name: "Table" }).click()
  must((await c.locator("table").count()) === 1, "and the table again")
})

await check("a choice: picked by a press or its number, something else written, sent once", async () => {
  const q = kit("question")
  must(await q.getByRole("button", { name: "Submit" }).isDisabled(), "nothing to send yet")
  await q.getByRole("radio").nth(1).click()
  await q.getByRole("button", { name: "Submit" }).click()
  must(String((await said("answer")).at(-1)) === "4:5", JSON.stringify(await said("answer")))
  await q.getByRole("radio").nth(2).click()
  await q.getByPlaceholder("Something else").fill("1:1 for the feed")
  await q.getByPlaceholder("Something else").press("Enter")
  must(String((await said("answer")).at(-1)) === "1:1 for the feed", JSON.stringify(await said("answer")))
})

await check("the queue: send one now, move one up, take one out", async () => {
  const q = kit("queue")
  await q.locator("li").nth(1).hover()
  await q.locator("li").nth(1).getByRole("button", { name: "Move up" }).click()
  must(String((await said("queue")).at(-1)[0]) === "And post it to #growth,Then make a swipe graph from the top three", JSON.stringify(await said("queue")))
  await q.locator("li").first().hover()
  await q.locator("li").first().getByRole("button", { name: "Send now" }).click()
  must(String((await said("send-now")).at(-1)) === "0", "send now names which")
  await q.locator("li").first().getByRole("button", { name: "Take out of the queue" }).click()
  must((await said("queue")).at(-1)[0].length === 1, "one taken out")
})

await check("a failed step: what the agent's computer said, and Run again", async () => {
  const r = kit("recovery")
  must(!/not_in_channel/.test(await r.textContent()), "the response is folded")
  await r.getByRole("button", { name: "Show response" }).click()
  must(/not_in_channel/.test(await r.textContent()), "and shown on a press")
  await r.getByRole("button", { name: "Run again" }).click()
  must((await said("restart")).length === 1, "Run again tells the page")
})

await check("pictures: opened large, closed by Escape", async () => {
  await kit("picture-grid").getByRole("button", { name: "Open hook-a.png" }).click()
  await page.getByRole("dialog", { name: "hook-a.png" }).waitFor({ timeout: 3000 })
  await shot("picture-open")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog", { name: "hook-a.png" }).waitFor({ state: "detached", timeout: 3000 })
})

await check("the thread: a turn's pieces are all drawn", async () => {
  const t = kit("raea-thread")
  for (const id of ["chat-you", "chat-agent", "chat-table", "chat-pictures", "chat-end", "chat-recovery", "chat-files", "chat-ask", "chat-goal-plan", "chat-queued"]) must((await t.locator(`[data-testid="${id}"]`).count()) > 0, `${id} is missing`)
  await t.locator('[data-testid="chat-ask"]').getByRole("radio").first().click()
  await t.locator('[data-testid="chat-ask"]').getByRole("button", { name: "Submit" }).click()
})

await check("no page errors", async () => must(!errors.length, errors.slice(0, 3).join(" | ")))
await b.close()
console.log(failed ? `NOT OK: ${failed} failed` : "PASS kit")
process.exit(failed ? 1 : 0)
