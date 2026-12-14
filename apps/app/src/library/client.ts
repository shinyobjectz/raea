// The page's side of libraries (raea-platform docs/libraries.feature): everything goes through the host's POST /host/library
// (host/library/service.ts), which talks to raea-api and indexes this machine's folders and drives.

export interface Source { id: string; library_id: string; kind: "folder" | "volume" | "cloud" | "drive"; root: string; label: string; online: boolean; here?: boolean; scanned_at?: number | null }
export interface HostLibrary { id: string; workspace: string; name: string; where?: "local" | "cloud"; created_by?: string | null; sources: Source[]; files: number; indexed: number }

export async function ask<T = unknown>(op: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/host/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, ...body }) })
  const text = await res.text()
  // the host answers a failure with its message as plain text (host/server.ts reply)
  if (!res.ok) throw new Error(text || `host said ${res.status}`)
  return JSON.parse(text) as T
}
