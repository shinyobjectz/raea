// A cut's floor measured on the farm beside its render's end (sdk/cloud deploy/host/jobs.py) is fetched by the agent VM's
// check instead of measured there (packs/floor.ts floorAhead, FETCH_SH), against a stand-in farm in a process of its
// own (floorAheadOr's wait holds this one): 202 while measuring, then the findings; a refusal is the floor's note
import { afterAll, beforeAll, expect, test } from "bun:test"
import { spawn, type ChildProcess } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { finding } from "raea/check"
import { floorAhead, floorAheadOr } from "../src/packs/floor.ts"
import type { FileFacts } from "../src/facts.ts"

const FARM_PY = String.raw`
import http.server, json, sys
asked = {}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.headers.get("authorization") != "Bearer farm-token":
            self.send_response(401); self.end_headers(); return
        call = self.path.rsplit("/", 1)[-1]
        asked[call] = asked.get(call, 0) + 1
        if call == "fc-ok" and asked[call] == 1:
            self.send_response(202); self.end_headers(); self.wfile.write(b'{"measuring": true}'); return
        body = {"fc-ok": {"raea": "0.1.17", "findings": [{"check": "blotching", "level": "warn", "says": "from the farm"}]},
                "fc-refused": {"refused": "flashing can't be screened"}}.get(call)
        if body is None:
            self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header("content-type", "application/json"); self.end_headers()
        self.wfile.write(json.dumps(body).encode())
s = http.server.HTTPServer(("127.0.0.1", 0), H)
print(s.server_address[1], flush=True)
s.serve_forever()
`

let farm: ChildProcess
let url = ""
beforeAll(async () => {
  farm = spawn("python3", ["-c", FARM_PY], { stdio: ["ignore", "pipe", "inherit"] })
  url = await new Promise<string>((res) => farm.stdout!.once("data", (b) => res(`http://127.0.0.1:${String(b).trim()}`)))
  process.env.RAEA_CLOUD_GPU_URL = url
  process.env.RAEA_CLOUD_GPU_TOKEN = "farm-token"
})
afterAll(() => {
  farm.kill()
  delete process.env.RAEA_CLOUD_GPU_URL
  delete process.env.RAEA_CLOUD_GPU_TOKEN
})

const cut = (call: string) => {
  const root = mkdtempSync(path.join(tmpdir(), "floor-farm-"))
  mkdirSync(path.join(root, "out", "cuts"), { recursive: true })
  const abs = path.join(root, "out", "cuts", "a.mp4")
  writeFileSync(abs, "x")
  writeFileSync(path.join(root, "out", "cuts", "a.render.json"), "{}")
  writeFileSync(path.join(root, "out", "cuts", "a.floor-call"), call)
  const later = new Date(Date.now() + 5000)
  utimesSync(path.join(root, "out", "cuts", "a.floor-call"), later, later)
  return { root, abs, f: { path: "out/cuts/a.mp4", abs, root, kind: "video", made: true } as unknown as FileFacts }
}

test("the farm's floor is fetched, waited for while it measures, and kept beside the cut (12-08)", () => {
  const { abs, f } = cut("fc-ok")
  floorAhead(f)
  const got = floorAheadOr(abs, path.join(path.dirname(abs), "a.render.json"), f.root)
  // the farm on an older raea answers in the flat shape, read as this one
  expect(got).toEqual([finding("blotching", "warn", "from the farm")])
  expect(JSON.parse(readFileSync(path.join(path.dirname(abs), "a.floor.json"), "utf8")).findings).toEqual(got)
})

test("a floor the farm refused is the floor's note, as one refused here is", () => {
  const { abs, f } = cut("fc-refused")
  floorAhead(f)
  const got = floorAheadOr(abs, path.join(path.dirname(abs), "a.render.json"), f.root)
  expect(got.length).toBe(1)
  expect(got[0].severity).toBe("note")
  expect(got[0].what).toContain("flashing can't be screened")
})
