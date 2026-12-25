// What the agent VM's Gemini agent, Google Antigravity (the ACP registry's antigravity-acp, pinned in agents.pin.json), reads,
// in one place, so a new pin changes this file and nothing else does. Since 1.5.29 the agent is the Antigravity CLI's
// `agy acp`, no longer the ACP server it was (agy_acp_server, 1.5.2 and before):
// - it reads no GEMINI_HOME. Its folder is `--gemini-dir`, which must be absolute; without it, it warns
//   "Failed to resolve GeminiDir \".gemini\": .gemini must be an absolute path" and uses ~/.gemini, the agent VM's own home,
//   where no run's sign-in is (B083: every Gemini run failed at its sign-in in about a second)
// - its data folder under that is antigravity-cli (was antigravity-acp): its transcripts are in antigravity-cli/brain
// - off macOS its Google token is antigravity-cli/antigravity-oauth-token, {token: {access_token, token_type,
//   refresh_token, expiry}, auth_method: "consumer"} (was antigravity-acp/acp_token.json, Google's authorized-user
//   JSON). Both are the same OAuth client's, so a sign-in kept from before carries over (checked on an agent VM: the old
//   file's client is the CLI's, and its refresh token signed the CLI in)
// - its ACP authenticate opens no sign-in on an agent VM ("No browser is available here"): a sign-in is `agy acp --login`,
//   which prints Google's link and reads back the code, or the whole address the browser landed on
// GEMINI_HOME stays the name raea cloud gives the folder (agent-env.ts); it's handed to Antigravity as --gemini-dir.
import path from "node:path"

/** the registry id raea cloud's Google sign-ins run (RAEA_GOOGLE_AGENT names another) */
export const GOOGLE_AGENT = process.env.RAEA_GOOGLE_AGENT ?? "antigravity-acp"
/** its data folder under its --gemini-dir */
export const AGY_DATA = "antigravity-cli"
/** its Google token's file under its --gemini-dir */
export const AGY_TOKEN = `${AGY_DATA}/antigravity-oauth-token`
/** its environment of its own on an agent VM: the token kept in that file, never asked of a keyring */
export const AGY_ENV: Record<string, string> = { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" }
/** the token file it kept before 1.5.29, which sign-ins from before carry */
const OLD_TOKEN = "antigravity-acp/acp_token.json"

/** an agent's arguments with its folder named: Antigravity gets `--gemini-dir`, made absolute; any other agent, its own */
export function agentArgs(a: { id: string; args: string[] }, geminiHome?: string): string[] {
  return a.id === GOOGLE_AGENT && geminiHome ? [...a.args, `--gemini-dir=${path.resolve(geminiHome)}`] : a.args
}

/** its sign-in: Google's link printed, then the code (or the address the browser landed on) read from its stdin */
export const agyLogin = (home: string): string[] => ["acp", "--login", `--gemini-dir=${path.resolve(home)}`]

/** a credential's files (google-token.ts) with the token file Antigravity reads, made from a sign-in kept before 1.5.29
 *  when the credential holds only that one. Its access token is left expired: Antigravity refreshes it before its
 *  first call */
export function withAgyToken(files: Record<string, unknown>): Record<string, unknown> {
  const old = files[OLD_TOKEN]
  if (files[AGY_TOKEN] !== undefined || typeof old !== "string") return files
  let refresh: unknown
  try {
    refresh = JSON.parse(old).refresh_token
  } catch {
    return files
  }
  if (typeof refresh !== "string" || !refresh) return files
  const token = { access_token: "", token_type: "Bearer", refresh_token: refresh, expiry: "2000-01-01T00:00:00Z" }
  return { ...files, [AGY_TOKEN]: JSON.stringify({ token, auth_method: "consumer" }) }
}
