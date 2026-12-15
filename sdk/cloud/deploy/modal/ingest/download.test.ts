import { strict as assert } from "node:assert"
import { once } from "node:events"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer, type RequestListener } from "node:http"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { download } from "./download.ts"

async function run(handle: RequestListener, limit?: number) {
  const server = createServer(handle)
  const dir = mkdtempSync(path.join(os.tmpdir(), "index-download-test-"))
  try {
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const at = server.address()
    assert(at && typeof at === "object")
    const file = await download(`http://127.0.0.1:${at.port}`, dir, "test.mp4", limit, 50)
    assert.equal(file, path.join(dir, "test.mp4"))
    return readFileSync(file, "utf8")
  } finally {
    server.close()
    server.closeAllConnections()
    rmSync(dir, { recursive: true, force: true })
  }
}

const headers = { etag: '"same"', "content-length": 6 }
test("a slow download gets one fresh connection and only one complete file", { timeout: 3000 }, async () => {
  let calls = 0
  const data = await run((req, res) => {
    res.writeHead(200, headers)
    if (++calls === 1) return void res.write("aa")
    assert.equal(req.headers["if-match"], headers.etag)
    res.end("abcdef")
  })
  assert.equal(data, "abcdef")
  assert.equal(calls, 2)
})

test("keep the original if a second connection fails or serves a different version", async () => {
  for (const status of [403, 200]) {
    let calls = 0
    const data = await run((_req, res) => {
      if (++calls === 1) {
        res.writeHead(200, headers).write("abc")
        setTimeout(() => res.end("def"), 250)
      } else res.writeHead(status, { ...headers, etag: '"different"' }).end("change")
    })
    assert.equal(data, "abcdef")
    assert.equal(calls, 2)
  }
})

test("leave fast and unversioned sources alone", async () => {
  let calls = 0
  assert.equal(await run((_req, res) => { calls++; res.writeHead(200, headers).end("abcdef") }), "abcdef")
  assert.equal(await run((_req, res) => {
    calls++
    res.write("abc")
    setTimeout(() => res.end("def"), 150)
  }), "abcdef")
  assert.equal(calls, 2)
})

test("preserve the HTTP status and the server's file size limit", async () => {
  await assert.rejects(run((_req, res) => { res.writeHead(410).end() }), { fetched: 410, status: 424 })
  await assert.rejects(run((_req, res) => { res.writeHead(200, headers).end("abcdef") }, 5), { status: 413 })
})

test("the original can still win while the retry is slow", { timeout: 3000 }, async () => {
  let calls = 0
  const data = await run((_req, res) => {
    res.writeHead(200, headers)
    if (++calls === 1) {
      res.write("abc")
      setTimeout(() => res.end("def"), 175)
    } else res.write("ab")
  })
  assert.equal(data, "abcdef")
  assert.equal(calls, 2)
})
