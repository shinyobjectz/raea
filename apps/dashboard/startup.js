// The small first module can consult the session while the rest of the dashboard downloads.
// It only prepares this navigation. A switch or a new sign-in always reads again.
import { api, authHeader, DESKTOP, LOCAL, request, state } from "/base.js"

export const homeFor = ws => !LOCAL && !DESKTOP && api("/v1/boards/spaces", {ws})

export async function opening() {
  let me
  if (!LOCAL && !/^Bearer /.test(authHeader())) {
    me = await request("/auth/session").then(r => r.ok ? r.json() : null).catch(() => null)
    if (!me?.email) return null
  }
  const saved = state.ws || me?.workspace?.id
  const [directory, home] = await Promise.all([
    api("/v1/workspaces", {ws:saved}),
    saved && homeFor(saved),
  ])
  const ws = saved || directory.current || directory.data?.[0]?.id
  return {me, ws, directory, home:saved ? home : await homeFor(ws)}
}

// A refusal can arrive before the sign-in screen has registered its handler.
export const firstOpen = opening().catch(error => ({error}))
