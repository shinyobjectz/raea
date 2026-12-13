import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { FEED_TOOLS } from "../../src/acp/protocol.ts"

// The feed's tools as an MCP server over stdio, which the agent starts from session/new's mcpServers (bridge.ts). Each
// call goes back to the bridge that launched the agent (RAEA_FEED_TOOLS, with its key) and answers with what the feed
// did. It holds no state of its own.

const url = process.env.RAEA_FEED_TOOLS
const key = process.env.RAEA_FEED_KEY ?? ""
if (!url) throw new Error("RAEA_FEED_TOOLS is unset: this server is started by the feed's ACP bridge")

const server = new Server({ name: "feed", version: "0.1.0" }, { capabilities: { tools: {} } })
// the agent editor's tool list (Launch.tools, via the bridge): only those are listed; the hub refuses the rest anyway
const allow = process.env.RAEA_FEED_ALLOW?.split(",").filter(Boolean)
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: Object.entries(FEED_TOOLS).filter(([name]) => !allow || allow.includes(name)).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })),
}))
server.setRequestHandler(CallToolRequestSchema, async (r) => {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-feed-key": key }, body: JSON.stringify({ name: r.params.name, input: r.params.arguments ?? {} }) })
  const out = (await res.json()) as { output?: unknown; error?: string }
  if (!res.ok) return { isError: true, content: [{ type: "text", text: out.error ?? `the feed answered ${res.status}` }] }
  return { content: [{ type: "text", text: typeof out.output === "string" ? out.output : JSON.stringify(out.output) }] }
})
await server.connect(new StdioServerTransport())
