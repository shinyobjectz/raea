// The page's usage statistics (docs/telemetry.feature TM4): an item opened, by its type, and a tool chosen, by its fixed
// name, posted to the host (host/telemetry.ts ask {op: "event"}), which sends them only when the person shares usage.
// Words only: never an item's title, a project's name or anything typed. A failed post is dropped.
export type UsageEvent = { name: "item_opened"; type: string; template?: string } | { name: "action"; action: string }

const WORD = /^[\w:.-]{1,60}$/

export function usage(e: UsageEvent) {
  const data = e.name === "item_opened" ? { type: e.type, ...(e.template ? { template: e.template } : {}) } : { name: e.action }
  if (!Object.values(data).every((v) => WORD.test(v))) return
  void fetch("/host/telemetry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "event", name: e.name, data }) }).catch(() => {})
}

/** A tool's id as usage statistics name it: a plugin's own id (named by whoever made it) is "plugin". */
export const toolName = (id: string) => (id.startsWith("plugin:") ? "plugin" : id)
