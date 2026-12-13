// The workspaces the dev server keeps out of reach (server.ts, RAEA_BOARD_HIDE). It runs on the staff token, which
// reaches every customer, so the rule is the server's: the page is never sent a hidden workspace and can't ask for one.

/** RAEA_BOARD_HIDE's ids: comma separated, spaces ignored */
export const hiddenIds = (list: string | undefined) => new Set((list ?? "").split(",").map((s) => s.trim()).filter(Boolean))

type Listed = { id?: string }
/** a workspace list's answer without the hidden ones: GET /v1/workspaces ({ data, current }) and the admin page's
 *  /v1/admin/overview ({ workspaces }); anything else is passed on as it came */
export function withoutHidden<T>(answer: T, hidden: Set<string>): T {
  if (!answer || typeof answer !== "object" || !hidden.size) return answer
  const a = { ...(answer as Record<string, unknown>) }
  const keep = (rows: unknown) => (Array.isArray(rows) ? rows.filter((w: Listed) => !hidden.has(String(w?.id))) : rows)
  if ("data" in a) a.data = keep(a.data)
  if ("workspaces" in a) a.workspaces = keep(a.workspaces)
  if (typeof a.current === "string" && hidden.has(a.current)) delete a.current
  return a as T
}
