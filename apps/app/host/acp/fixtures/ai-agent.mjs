// A stand-in ACP agent for onboard-ai.test.ts: node ai-agent.mjs DIR MODE
//   ready     signed in; answers the handshake with "ready"
//   terminal  like Kimi: logs in only from a terminal (node ai-agent.mjs DIR login prints a device code and waits for
//             DIR/entered), then answers
//   keyed     like Codex with no ChatGPT login: takes only an OpenAI API key, from OPENAI_API_KEY at authenticate
//   browser   like ChatGPT or Gemini: its sign-in is its own page in the browser, done at authenticate; it waits for
//             DIR/entered (and writes DIR/authenticating while it waits, its pid in it)
//   google    like Google Antigravity's ACP server (antigravity-acp 1.5.0, as probed 11-20): Log in with Google is its
//             own page in the browser, as browser's is; its Gemini API key method doesn't name its provider, and it
//             reads GEMINI_API_KEY only once that method is picked
//   chatty    signed in, but answers the handshake with something else
//   claude    like claude-agent-acp signed out: a session opens all the same, auth/status says "unauthenticated", and a
//             turn fails with auth_required; its login (node ai-agent.mjs DIR claude-login) opens its own page and
//             takes a code pasted back on stdin
//   expired   like claude-agent-acp whose login ran out: auth/status still says "authenticated", a turn fails
//   quota     like codex-acp on a ChatGPT plan that's used up: a session opens, and a turn fails with JSON-RPC's
//             "Internal error", its words in data (a Windows PC, 11-17: "Quota exceeded. Check your plan and billing
//             details.")
//   opencode  like OpenCode signed in to nothing (2.3.2, as probed 12-29): no credentials needed, a session opens on
//             its free models (opencode/big-pickle, opencode/*-free) and its one auth method is OpenCode's own login
//   opencode-go  the same, signed in to OpenCode Go: the models include opencode-go/* beside the free ones
// Like claude-agent-acp, a terminal login is offered only to a client that says it can run one: auth.terminal (the
// method without its command) or _meta "terminal-auth" (with it). Told neither, it offers none.
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"

const [dir, mode] = process.argv.slice(2)
const creds = path.join(dir, "credentials")
const self = [process.argv[1], dir]
if (mode === "login") {
  console.log("Please visit https://login.example/device?user_code=WXYZ-9876 to sign in")
  console.log("Verification code: WXYZ-9876")
  console.log("Code expires in 900s.")
  const t = setInterval(() => existsSync(path.join(dir, "entered")) && (clearInterval(t), writeFileSync(creds, "ok"), process.exit(0)), 50)
} else if (mode === "claude-login") {
  // Claude's `auth login --claudeai`: it opens its page itself, and a code from the page is pasted back here
  console.log("Opening browser to sign in…")
  console.log("If the browser didn't open, visit: https://claude.example/oauth/authorize?code=true&state=s")
  process.stdout.write("Paste code here if prompted > ")
  createInterface({ input: process.stdin }).on("line", (l) => l.trim() && (writeFileSync(creds, "ok"), console.log("\nLogin successful."), process.exit(0)))
} else {
  let authed = mode === "ready" || mode === "chatty" || mode === "quota" || existsSync(creds)
  const signedIn = () => authed || existsSync(creds)
  const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
  const terminal = (caps, method, login) => {
    if (caps?._meta?.["terminal-auth"] === true) return [{ ...method, _meta: { "terminal-auth": { command: process.execPath, args: [...self, login], env: {} } } }]
    if (caps?.auth?.terminal === true) return [method]
    return []
  }
  const methods = (caps) =>
    mode === "terminal"
      ? terminal(caps, { id: "login", type: "terminal", name: "Login", args: ["--login"] }, "login")
      : mode === "claude" || mode === "expired"
        ? terminal(caps, { id: "claude-ai-login", type: "terminal", name: "Claude Subscription", args: ["--cli", "auth", "login", "--claudeai"] }, "claude-login")
        : mode === "keyed"
          ? [{ id: "api-key", name: "API Key", _meta: { "api-key": { provider: "openai" } } }]
          : mode === "browser"
            ? [{ id: "chatgpt", name: "Login with ChatGPT" }]
            : mode === "google"
              ? [
                  { id: "oauth-personal", name: "Log in with Google" },
                  { id: "oauth-business", name: "Log in with Gemini Enterprise" },
                  { id: "gemini-api-key", name: "Gemini API key" },
                  { id: "agent-platform", name: "Gemini Enterprise Agent Platform" },
                ]
              : mode === "opencode" || mode === "opencode-go"
                ? [{ id: "opencode-login", name: "Login with opencode" }]
                : []
  const claudeLike = mode === "claude" || mode === "expired"
  // OpenCode's session reports its models as a config option (probe.ts modelsOf): only the free ones signed out
  const opencode = mode === "opencode" || mode === "opencode-go"
  const opencodeModels = () => [
    { value: "opencode/big-pickle", name: "opencode/Big Pickle" },
    { value: "opencode/deepseek-v4.1-flash-free", name: "opencode/DeepSeek V4.1 Flash Free" },
    ...(mode === "opencode-go" ? [{ value: "opencode-go/gemini-4-argon", name: "opencode-go/Gemini 4 Argon" }] : []),
  ]
  const sessionConfig = opencode ? [{ id: "model", name: "Model", category: "model", type: "select", currentValue: mode === "opencode-go" ? "opencode-go/gemini-4-argon" : "opencode/big-pickle", options: opencodeModels() }] : undefined
  createInterface({ input: process.stdin }).on("line", (l) => {
    const m = JSON.parse(l)
    if (m.method === "initialize")
      send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: claudeLike ? { auth: { logout: {}, status: {} } } : {}, agentInfo: { name: "stand-in", title: "Stand-in AI" }, authMethods: methods(m.params?.clientCapabilities) } })
    else if (m.method === "auth/status" && claudeLike) send({ id: m.id, result: { state: signedIn() || mode === "expired" ? "authenticated" : "unauthenticated" } })
    else if (m.method === "authenticate") {
      const method = m.params?.methodId
      if (mode === "keyed" && process.env.OPENAI_API_KEY) (authed = true), send({ id: m.id, result: {} })
      else if (mode === "google" && method === "gemini-api-key" && process.env.GEMINI_API_KEY) (authed = true), send({ id: m.id, result: {} })
      else if (mode === "browser" || (mode === "google" && method === "oauth-personal")) {
        writeFileSync(path.join(dir, "authenticating"), String(process.pid))
        const t = setInterval(() => existsSync(path.join(dir, "entered")) && (clearInterval(t), writeFileSync(creds, "ok"), (authed = true), send({ id: m.id, result: {} })), 50)
      } else send({ id: m.id, error: { code: -32000, message: "Authentication required" } })
    } else if (m.method === "session/new") send(signedIn() || claudeLike || opencode ? { id: m.id, result: { sessionId: "s-1", ...(sessionConfig ? { configOptions: sessionConfig } : {}) } } : { id: m.id, error: { code: -32000, message: "Authentication required" } })
    else if (m.method === "session/prompt") {
      if (claudeLike && !existsSync(creds)) return send({ id: m.id, error: { code: -32000, message: "Authentication required" } })
      if (mode === "quota") return send({ id: m.id, error: { code: -32603, message: "Internal error", data: { message: "Quota exceeded. Check your plan and billing details.", codexErrorInfo: "usageLimitExceeded" } } })
      const text = mode === "chatty" ? "Hello! How can I help you today?" : "ready"
      send({ method: "session/update", params: { sessionId: "s-1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } })
      send({ id: m.id, result: { stopReason: "end_turn" } })
    } else if (m.id !== undefined) send({ id: m.id, result: {} })
  })
}
