import { mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, expect, test } from "vitest"
import { ask, bundle, closeArtifacts, next } from "./artifact.ts"

const dir = mkdtempSync(path.join(os.tmpdir(), "raea-artifact-test-"))
const file = (name: string, src: string) => (writeFileSync(path.join(dir, name), src), path.join(dir, name))
afterAll(() => closeArtifacts())

test("an agent's .tsx and its own files link into a script the frame runs, with its Tailwind classes over the feed's tokens", { timeout: 30_000 }, async () => {
  const src = file(
    "hello.tsx",
    `import { useItem } from "@raea/app"
import { Row } from "./row"
export default function Hello() {
  const item = useItem()
  return <Row text={item?.title ?? "…"} />
}`,
  )
  file("row.tsx", `export const Row = ({ text }: { text: string }) => <p className="text-accent tracking-tighter">{text}</p>`)
  const b = await bundle(src)
  expect(b.error).toBeUndefined()
  // run as the frame runs it, with stand-ins for the frame's packages
  const asked: string[] = []
  const pkg = (spec: string) => (asked.push(spec), spec === "@raea/app" ? { useItem: () => ({ title: "Hi" }) } : { jsx: (t: unknown, p: unknown) => ({ t, p }), jsxs: () => null })
  const exports = new Function("require", b.code!)(pkg) as { default: () => { t: (p: unknown) => unknown; p: unknown } }
  const el = exports.default()
  expect((el.t as (p: unknown) => { p: { className: string } })(el.p).p.className).toBe("text-accent tracking-tighter")
  expect(asked).toEqual(expect.arrayContaining(["@raea/app", "react/jsx-runtime"]))
  expect(b.css).toContain(".tracking-tighter")
  expect(b.css).toContain(".text-accent")
  expect(b.css).toContain("--accent")
})

test("a package the frame doesn't supply is refused, naming it and where", { timeout: 30_000 }, async () => {
  const src = file("fetchy.tsx", `import x from "lodash"\nexport default () => <p>{x}</p>`)
  const b = await bundle(src)
  expect(b.error?.message).toMatch(/lodash can't be imported here.*react, react\/jsx-runtime, react-dom\/client, @raea\/app/)
  expect(b.error?.file).toBe(src)
  expect(b.error?.line).toBe(1)
})

test("a file that doesn't compile answers with its message, file and line", { timeout: 30_000 }, async () => {
  const src = file("broken.tsx", `export default function Broken() {\n  return <div>\n}\n`)
  const b = await bundle(src)
  expect(b.code).toBeUndefined()
  expect(b.error?.message).toBeTruthy()
  expect(b.error?.file).toContain("broken.tsx")
  expect(b.error?.line).toBeGreaterThanOrEqual(2)
})

test("an edit is a new version: next() wakes on it, and the bundle is rebuilt", { timeout: 30_000 }, async () => {
  const src = file("count.tsx", `export default () => <p>one</p>`)
  const first = await bundle(src)
  expect(first.code).toContain("one")
  const waiting = next(src, first.version, 10_000)
  setTimeout(() => writeFileSync(src, `export default () => <p>two</p>`), 100)
  const { version } = await waiting
  expect(version).toBe(first.version + 1)
  const second = await bundle(src)
  expect(second.version).toBe(version)
  expect(second.code).toContain("two")
})

test("a watcher's event for a write the build already read is no new version", { timeout: 30_000 }, async () => {
  const src = file("late.tsx", `export default () => <p>same</p>`)
  const first = await bundle(src)
  // written again with the same content, once the watcher is armed: an event, nothing new
  await new Promise((ok) => setTimeout(ok, 300))
  writeFileSync(src, `export default () => <p>same</p>`)
  expect(await next(src, first.version, 1500)).toEqual({ version: first.version })
})

test("only a .tsx that exists, and only the two ops", async () => {
  expect(() => bundle(path.join(dir, "nope.tsx"))).toThrow(/no artifact file/)
  expect(() => bundle(file("x.ts", "export {}"))).toThrow(/a \.tsx file/)
  await expect(ask({ op: "delete", src: path.join(dir, "count.tsx") })).rejects.toThrow(/bundle or next/)
})
