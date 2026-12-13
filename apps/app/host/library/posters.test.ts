import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { fileOf, posterFile, withPosters } from "./posters.ts"

const root = mkdtempSync(path.join(os.tmpdir(), "posters-"))
mkdirSync(path.join(root, "assets"))
writeFileSync(path.join(root, "assets/a.jpg"), "x")
const src = { label: "~/stay", root }
const placed = (id: string) => (id === "src_here" ? src : null)

describe("a library file's poster", () => {
  it("is asked from the store for a picture or a video on this Mac that the indexer has no poster for", () => {
    const rows = withPosters(
      [
        { path: "~/stay/assets/a.jpg", source: "src_here", kind: "image", thumb_url: null },
        { path: "~/stay/assets/b.mp4", source: "src_here", kind: "video", thumb_url: "/host/library/thumb?k=abc" },
        { path: "~/stay/assets/c.wav", source: "src_here", kind: "audio", thumb_url: null },
        { path: "~/else/d.jpg", source: "src_away", kind: "image", thumb_url: null },
      ],
      placed,
    )
    expect(rows.map((r) => r.thumb_url)).toEqual([`/host/library/thumb/a.jpg?${new URLSearchParams({ s: "src_here", p: "~/stay/assets/a.jpg" })}`, "/host/library/thumb?k=abc", null, null])
    expect(posterFile(new URL(rows[0].thumb_url!, "http://host").searchParams, placed)).toBe(path.join(root, "assets/a.jpg"))
  })

  it("never names a file outside the source's folder, a dot file, or one that isn't there", () => {
    expect(fileOf(src, "~/stay/../secret.jpg")).toBeNull()
    expect(fileOf(src, "~/stay/.env")).toBeNull()
    expect(fileOf(src, "~/other/a.jpg")).toBeNull()
    expect(fileOf(src, "/etc/passwd")).toBeNull()
    expect(posterFile(new URLSearchParams({ s: "src_here", p: "~/stay/assets/gone.jpg" }), placed)).toBeNull()
    expect(posterFile(new URLSearchParams({ s: "src_away", p: "~/stay/assets/a.jpg" }), placed)).toBeNull()
  })
})
