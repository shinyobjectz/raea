import { expect, test, vi } from "vitest"

// 0.1.4 review: comment and note ids counted from page load, so every reload began again at cm-1, a kept item came to
// hold two cm-1s, and comment_task and `raea show --working` marked the wrong comment.
test("a comment's or note's id is new after a reload: no two are the same, even in the same millisecond", async () => {
  const first = await import("./ids")
  const before = first.noteId("cm", 1_700_000_000_000)
  // a reload: the module (and anything it counted) starts again
  vi.resetModules()
  const again = await import("./ids")
  const after = again.noteId("cm", 1_700_000_000_000)
  expect(before).not.toBe(after)
  expect(before).toMatch(/^cm-[0-9a-z]+-[0-9a-z]+$/)
  const many = new Set(Array.from({ length: 2000 }, () => again.noteId("n-new", 1_700_000_000_000)))
  expect(many.size).toBe(2000)
  // the ids the host and the CLI take (host/tasks.ts, raea show --working ID)
  for (const id of many) expect(id).toMatch(/^[\w.-]{1,200}$/)
})
