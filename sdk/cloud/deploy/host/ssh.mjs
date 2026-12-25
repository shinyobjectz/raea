// ssh's way to server NUMBER, over its own tunnel (door.ts, ssh_way.py): what it is sent on stdin goes to the server's sshd.
//   ssh -o ProxyCommand="node ssh.mjs NUMBER" root@raea-host-NUMBER        (ssh.sh NUMBER says the rest of it)
import { createHmac } from "node:crypto"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
const n = process.argv[2]
if (!/^\d{1,4}$/.test(n ?? "")) process.exit(2)
const pass = createHmac("sha256", readFileSync(`${homedir()}/.config/raea-hosts/key`, "utf8").trim()).update(`ssh:${n}`).digest("hex")
const ws = new WebSocket(`wss://raea-host-door.shane-6d4.workers.dev/v1/ssh/${n}`, { headers: { authorization: `Bearer ${pass}` } })
ws.binaryType = "arraybuffer"
ws.onopen = () => {
  process.stdin.on("data", (d) => ws.send(d))
  process.stdin.on("end", () => ws.close())
}
ws.onmessage = (m) => process.stdout.write(Buffer.from(m.data))
ws.onclose = () => process.exit(0)
ws.onerror = () => { console.error(`raea host: server ${n}'s ssh doesn't answer at the door`); process.exit(1) }
