// prints the window's data-testid nodes (rects), for checks: node v3/ui.mjs PORT
const port = process.argv[2] || 7593
const r = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ui", arguments: {} } }) })
const j = await r.json()
for (const n of JSON.parse(j.result.content[0].text).nodes) console.log(n.id, JSON.stringify(n.rect), n.visible ? "visible" : "hidden")
