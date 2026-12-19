import { expect, test } from "bun:test"
import { onProjectBoard, filterProjects, filesByVersion } from "../project-mode.js"

test("the dashboard excludes developer runs even on stale or mixed responses", () => {
  const work = { id: "work", tags: ["Test"] }, trial = { id: "test", mode: "test" }
  expect(onProjectBoard(trial)).toBe(false)
  expect(onProjectBoard(work)).toBe(true)
  expect(filterProjects([work, trial])).toEqual([work])
  expect(filterProjects([trial])).toEqual([])
})

test("choosing files keeps the exact report and original positions, even when other links are mixed in", () => {
  const id = "file-" + "0".repeat(24)
  const link = "https://api.raea.test/f/bot/" + id + "?sig=one"
  const reports = [{ at: 7, step: "Plan", links: [] }, { at: 9, step: "Edit", links: ["https://example.org", link] }]
  const versions = filesByVersion(reports, { [id]: "Episode.mp4" })
  expect(versions).toEqual([{ report: 1, at: 9, step: "Edit", options: [{ value: "1", label: "Episode.mp4" }] }])
})

test("Start notice reflects the saved project's state, including an immediate failure", async () => {
  const { startNotice } = await import("../project-mode.js")
  expect(startNotice({ mode: "test", status: "failed", error: "No computer available. Check setup." }, "Brief"))
    .toBe("Private test saved. Start failed. No computer available")
  expect(startNotice({ mode: "test", status: "working" }, "Brief")).toBe("Private test started")
  expect(startNotice({ mode: "test", status: "queued" }, "Brief")).toBe("Private test queued")
  expect(startNotice({ status: "failed" }, "Brief")).toBe("Project saved. Start failed.")
  expect(startNotice({ status: "working" }, "Brief")).toBe("Added to Brief")
})
