// A stand-in ACP agent for login.test.ts: like Kimi, it logs in only from a terminal (authMethods type "terminal"), and
// refuses sessions until its login has written DIR/credentials. Like claude-agent-acp, it offers that login only to a
// client that says it can run one (auth.terminal, or _meta "terminal-auth" for the method's own command).
//   node login-agent.mjs DIR          (the agent)        node login-agent.mjs DIR login   (its terminal login)
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"

const [dir, mode] = process.argv.slice(2)
const creds = path.join(dir, "credentials")
if (mode === "login") {
  console.log("Opening browser for device login: https://login.example/authorize_device?user_code=ABCD-1234")
  console.log("If the browser did not open, paste the URL above and enter code: ABCD-1234")
  console.log("Code expires in 1800s.")
  // the person enters the code: the test writes DIR/entered
  const t = setInterval(() => existsSync(path.join(dir, "entered")) && (clearInterval(t), writeFileSync(creds, "ok"), process.exit(0)), 50)
} else {
  const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
  const methods = (caps) => {
    const method = { id: "login", type: "terminal", name: "Login", args: ["--login"] }
    if (caps?._meta?.["terminal-auth"] === true) return [{ ...method, _meta: { "terminal-auth": { command: process.execPath, args: [process.argv[1], dir, "login"], env: {} } } }]
    return caps?.auth?.terminal === true ? [method] : []
  }
  createInterface({ input: process.stdin }).on("line", (l) => {
    const m = JSON.parse(l)
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: "Stand-in" }, authMethods: methods(m.params?.clientCapabilities) } })
    else if (m.method === "session/new")
      send(existsSync(creds) ? { id: m.id, result: { sessionId: "s-1" } } : { id: m.id, error: { code: -32000, message: "Authentication required" } })
    else if (m.method === "authenticate") send({ id: m.id, error: { code: -32000, message: "Authentication required" } })
  })
}
