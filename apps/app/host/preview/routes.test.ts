// host/preview/routes.ts: a card's changes to a composition (raea docs/preview.feature PV4d).
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { askJsx, lookFile } from "./routes.ts"

const SRC = `export const Piece = () => (
  <div title="Shapes">Five shapes</div>
)
`

describe("a card's changes to a composition", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "jsx-fork-"))
  mkdirSync(path.join(dir, ".raea"))
  writeFileSync(path.join(dir, ".raea/project"), "")
  const file = path.join(dir, "piece.tsx")
  writeFileSync(file, SRC)
  const key = "piece.tsx:2:3"
  const tsx = () => readdirSync(dir).filter((f) => f.endsWith(".tsx")).sort()
  const title = (f: string) => /title="([^"]*)"/.exec(readFileSync(path.join(dir, f), "utf8"))![1]

  it("starts one version, keeps later changes in it, and Undo puts each back there", () => {
    // a field clicked into sends the value it has: no version, nothing to undo
    const same = askJsx({ op: "set", shown: file, key, name: "title", value: "Shapes", fork: true })
    expect([same.forked, same.undoable, tsx()]).toEqual([undefined, false, ["piece.tsx"]])
    const first = askJsx({ op: "set", shown: file, key, name: "title", value: "Shapes!", fork: true })
    expect(first.forked).toBe(path.join(dir, "piece-v2.tsx"))
    // the card still names the file it was picked in, whether the stage shows that file or the new version
    const second = askJsx({ op: "set", shown: file, key, name: "title", value: "Shapes!!", fork: true })
    const third = askJsx({ op: "set", shown: first.forked, key, name: "title", value: "Shapes!!!", fork: true })
    expect(second.forked).toBeUndefined()
    expect(third.forked).toBeUndefined()
    expect(tsx()).toEqual(["piece-v2.tsx", "piece.tsx"])
    expect([title("piece.tsx"), title("piece-v2.tsx")]).toEqual(["Shapes", "Shapes!!!"])
    expect(askJsx({ op: "read", shown: first.forked, key }).element?.attrs.find((a) => a.name === "title")?.value).toBe("Shapes!!!")
    askJsx({ op: "undo", shown: first.forked, key })
    expect(title("piece-v2.tsx")).toBe("Shapes!!")
    askJsx({ op: "undo", shown: file, key })
    askJsx({ op: "undo", shown: file, key })
    expect([title("piece.tsx"), title("piece-v2.tsx")]).toEqual(["Shapes", "Shapes"])
    expect(askJsx({ op: "read", shown: file, key }).undoable).toBe(false)
  })
})

describe("a chat's pictures (/host/look)", () => {
  const ask = async (q: string) => {
    const res = { statusCode: 200, body: "", setHeader() {}, end(b?: string) { this.body = b ?? "" } }
    await lookFile({ url: `/host/look/x.jpg?${q}` } as never, res as never)
    return res
  }
  it("refuses what isn't a picture or video by its absolute path, and what isn't there", async () => {
    for (const q of ["path=out%2Fa.png", "path=%2Fetc%2Fpasswd", `path=${encodeURIComponent(path.join(os.tmpdir(), "no-such.png"))}`]) {
      const r = await ask(q)
      expect(r.statusCode).toBe(404)
    }
    expect((await ask("path=%2Fetc%2Fpasswd")).body).toMatch(/absolute path/)
  })
})
