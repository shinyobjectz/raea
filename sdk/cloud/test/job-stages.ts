// A render job's moments as the agent VM sees them (src/index.ts job onStage): taken, first, ended, files, in that order,
// against a stand-in farm whose first answer is a closed connection, so the send is made twice. Run: node test/job-stages.ts (prints ok, or FAIL and exits 1)
import http from "node:http"
import { RaeaCloud, type JobStage } from "../src/index.ts"

const fail = (m: string): never => {
  console.error(`FAIL ${m}`)
  process.exit(1)
}
let polls = 0
let sends = 0
const server = http.createServer((req, res) => {
  if (req.method === "POST" && ++sends === 1) return void req.socket.destroy()
  const u = new URL(req.url ?? "/", "http://x")
  req.resume()
  req.on("end", () => {
    if (req.method === "POST" && u.pathname === "/v1/jobs") return res.end(JSON.stringify({ id: "j1" }))
    if (req.method === "GET" && u.pathname === "/v1/jobs/j1") {
      polls++
      const body = polls === 1 ? { log: [], next: 0 } : polls === 2 ? { log: [{ out: "raea farm: drawing\n" }], next: 1 } : { log: [], next: 1, exit: 0 }
      return res.end(JSON.stringify(body))
    }
    if (req.method === "GET" && u.pathname === "/v1/jobs/j1/out") return res.end(Buffer.from("tar"))
    if (req.method === "DELETE") return res.end("{}")
    res.statusCode = 404
    res.end("{}")
  })
})
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
const port = (server.address() as { port: number }).port
const seen: [JobStage, number][] = []
const cloud = new RaeaCloud({ url: `http://127.0.0.1:${port}`, token: "t" })
const { exit, files } = await cloud.job(["render", "edit.tsx", "-o", "out/a.mp4"], new Uint8Array([1]), { as: "tar", onStage: (s, sec) => seen.push([s, sec]) })
server.close()
sends === 2 || fail(`sent ${sends} times`)
exit === 0 || fail(`exit ${exit}`)
new TextDecoder().decode(files) === "tar" || fail("files")
const names = seen.map(([s]) => s).join(" ")
names === "taken first ended packed files" || fail(`stages: ${names}`)
seen.every(([, s], i) => s >= 0 && (i === 0 || s >= seen[i - 1][1])) || fail(`seconds out of order: ${JSON.stringify(seen)}`)
console.log("ok")
