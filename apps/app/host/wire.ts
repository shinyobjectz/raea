// The states the host reports to the app's UI, defined once. Each was written out twice before (11-08), once where the
// host makes it and once where a screen reads it, so renaming a state in one place left the other silently stale.
// Types only and no imports: tsconfig.app.json includes this one host file, so src imports it as `import type`.
// See docs/state-machines.md for the convention these follow.

/** host/update.ts's updater, as Settings > Update and the update prompt (shell/UpdatePrompt.tsx) show it. "ready": the
 * Mac app downloaded and checked the new version, and a restart swaps it in. "available": the Windows or Linux app
 * found a newer build, which the person downloads and installs over this one. */
export type UpdateState = "off" | "idle" | "checking" | "current" | "downloading" | "ready" | "available" | "failed"
export interface UpdateStatus {
  /** false outside the desktop app */
  app: boolean
  version?: string
  state: UpdateState
  /** the newer version found, while downloading, once ready, or available */
  next?: string
  /** "available", or "failed" when raea.app couldn't swap the new version in: where the new build downloads from */
  download?: string
  error?: string
  checked?: string
  /** the new version's feature loop under /media (whats-new/<version>.mp4), once the host has it */
  video?: string
}

/** a browser sign-in the host waits on (raea's link code, made.app's sign-in): null before one was asked for */
export type Link = { state: "waiting" | "signed-in" | "failed"; error?: string }

/** Kimi's two account systems, as its CLI names them: kimi.ai ("global") and kimi.com ("mainland-cn", mainland China) */
export type KimiRegion = "global" | "mainland-cn"
/** where a Kimi login signs in with nothing picked, and why (host/acp/kimi.ts kimiRegion): op ai-region */
export interface KimiRegionAnswer {
  region?: KimiRegion
  why: "asked" | "pinned" | "saved" | "marker" | "set" | "guess"
}

/** host/onboard-ai.ts connecting an AI: install, then its sign-in, then a first answer */
export type ConnectPhase = "install" | "login" | "handshake" | "ready" | "failed"
export interface Connect<Id extends string = string, Provider extends string = string> {
  id: Id
  label: string
  phase: ConnectPhase
  /** install: bytes so far and in all, for an archive raea downloads */
  got?: number
  total?: number
  /** login: the agent's own device code and page (Kimi), or `browser` when the agent opened its own page (ChatGPT) */
  login?: { url?: string; code?: string; expires?: number; opened?: boolean; paste?: boolean }
  browser?: boolean
  /** Kimi's login: the account system it signs in at (kimi.ai's "global", kimi.com's "mainland-cn"), so Try again and
   *  the page's choice keep to it */
  region?: KimiRegion
  /** login: the provider whose API key would do, when that's the agent's only way in */
  needsKey?: Provider
  /** failed: which part, and what it said */
  part?: "install" | "start" | "login" | "answer"
  error?: string
  /** ready: the agent's own name and how long the handshake's answer took */
  name?: string
  seconds?: number
}
