import { expect, test } from "vitest"
import { columns } from "./state"
import type { Post } from "./client"

const now = 1_000_000_000
const post = (id: string, at: number, status: string, more = {}) => ({ id, at, caption: "", canceled_at: null, targets: [{ status }], ...more }) as unknown as Post

test("what's ahead is soonest first; what's behind has a retry first, then newest first", () => {
  const c = columns(
    [post("old", now - 9e6, "published"), post("bad", now - 8e6, "failed"), post("new", now - 1e6, "published"), post("later", now + 9e6, "queued"), post("soon", now + 1e6, "queued"), post("going", now - 10, "uploading")],
    {},
    now,
  )
  expect(c.ahead.map((p) => p.id)).toEqual(["going", "soon", "later"])
  expect(c.behind.map((p) => p.id)).toEqual(["bad", "new", "old"])
})

test("a hidden alert is an ordinary post again", () => {
  expect(columns([post("bad", now - 8e6, "failed"), post("new", now - 1e6, "published")], { bad: "quiet" }, now).behind.map((p) => p.id)).toEqual(["new", "bad"])
})
