import { expect, test } from "vitest"
import { finishedOf, MOST, unposted } from "./projects"
import type { Post } from "./client"

const row = (id: string, project: string | null, at: number, type = "video") => ({ id, type, name: `${id}.mp4`, project, src: `https://x/${id}`, created_at: at })
const projects = [{ id: "a", title: "Autumn ad", status: "done" }, { id: "b", title: "Still going", status: "needs_you" }]

test("Finished holds done projects' videos, newest first", () => {
  const list = finishedOf([row("1", "a", 1), row("2", "a", 3), row("3", "b", 9), row("4", null, 9), row("5", "a", 9, "image"), { ...row("6", "a", 9), src: null }], projects)
  expect(list.map((f) => [f.key, f.title])).toEqual([["project:2", "Autumn ad"], ["project:1", "Autumn ad"]])
})

test("a video that went out, is scheduled or is marked ready leaves Finished, and a canceled post brings it back", () => {
  const list = finishedOf([row("1", "a", 1), row("2", "a", 2), row("3", "a", 3)], projects)
  const post = (item: string, canceled_at: number | null = null) => ({ item, canceled_at }) as Post
  expect(unposted(list, [post("project:1"), post("project:2", 5)], [{ key: "project:3" }]).map((f) => f.key)).toEqual(["project:2"])
  expect(unposted(finishedOf(Array.from({ length: 60 }, (_, i) => row(`${i}`, "a", i)), projects), [], [])).toHaveLength(MOST)
})
