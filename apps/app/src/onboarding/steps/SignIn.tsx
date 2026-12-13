import { useEffect, useRef, useState } from "react"
import { copyText, openLink } from "@/lib/native"
import { host } from "../host"
import { Button } from "@/ui/primitives"
import { COPY } from "../copy"
import { BIG, Frame } from "../Frame"

// Signing in on the desktop (raea docs/onboarding.feature OB-E1, OB-L). By GitHub: the host asks for GitHub's device
// code (host/auth.ts); the code goes on the clipboard and github.com/login/device opens, so it's one paste, and the
// page moves on by itself when GitHub says yes. From the web: raea's own link code, its page opened with the code in
// the URL (host/onboard-account.ts link-start), where the person is already signed in and presses Link. By Apple or
// Google: that provider's sign-in in the browser, which hands back to this computer's loopback address (host/desktop-signin.ts);
// no code, no Link, and the step moves on once it's done.

type Shown = { state: "asking" } | { state: "code"; code: string; url: string; copied: boolean } | { state: "failed"; error: string }

export function SignIn({ via, done, back }: { via: "github" | "google" | "apple" | "link"; done: () => void; back: () => void }) {
  const [shown, setShown] = useState<Shown>({ state: "asking" })
  const [tries, setTries] = useState(0)
  const live = useRef(true)
  const c = COPY.signIn

  useEffect(() => {
    live.current = true
    let timer: ReturnType<typeof setInterval> | undefined
    ;(async () => {
      try {
        const start = via === "github"
          ? await host<{ state: string; code?: string; url?: string; error?: string }>("/host/auth", { op: "start" }).then((s) => {
              if (s.state !== "waiting" || !s.code || !s.url) throw new Error(s.error ?? "GitHub didn't give a code. Check your connection and try again.")
              return { code: s.code, url: s.url }
            })
          : await host<{ code?: string; url: string }>("/host/onboard", { op: "link-start", provider: via === "link" ? undefined : via })
        // Apple and Google have no code: their sign-in hands back to this computer by itself (host/desktop-signin.ts)
        const copied = start.code ? await copyText(start.code) : false
        await openLink(start.url)
        if (!live.current) return
        setShown({ state: "code", code: start.code ?? "", url: start.url, copied })
        timer = setInterval(async () => {
          const s = via === "github" ? await host<{ state: string; error?: string }>("/host/auth", { op: "status" }) : await host<{ state: string; error?: string }>("/host/onboard", { op: "link-status" })
          if (!live.current) return
          if (s.state === "signed-in") return clearInterval(timer), done()
          if (s.state === "failed") return clearInterval(timer), setShown({ state: "failed", error: s.error ?? c.expired })
        }, 1500)
      } catch (e) {
        if (live.current) setShown({ state: "failed", error: (e as Error).message })
      }
    })()
    return () => {
      live.current = false
      clearInterval(timer)
    }
  }, [via, tries])

  const cancel = () => {
    if (via === "github") void host("/host/auth", { op: "cancel" }).catch(() => {})
    back()
  }
  const who = via === "apple" ? "Apple" : via === "google" ? "Google" : null
  const title = via === "github" ? c.title : who ? c.providerTitle(who) : c.linkTitle
  const body = via === "github" ? c.body : who ? c.providerBody(who) : shown.state === "failed" ? c.linkFailedBody : c.linkBody
  return (
    <Frame step="signin" title={title} body={body} back={cancel}>
      {shown.state === "asking" && <p className="text-sm text-ink-3">{c.asking}</p>}
      {shown.state === "code" && who && (
        <div className="flex flex-col gap-3">
          <div>
            <Button className={BIG} data-testid="onb-open" onClick={() => void openLink(shown.url)}>
              {c.openProviderAgain(who)}
            </Button>
          </div>
          <p className="text-2xs text-ink-4">{c.waiting}</p>
        </div>
      )}
      {shown.state === "code" && !who && (
        <div className="flex flex-col gap-3">
          <p className="font-mono text-3xl tracking-[0.2em] text-ink tabular" data-testid="onb-code" data-text={shown.code}>
            {shown.code}
          </p>
          <p className="text-xs text-ink-3" data-testid="onb-copied">
            {shown.copied ? c.copied : c.notCopied}
          </p>
          <div className="flex gap-2">
            <Button className={BIG} data-testid="onb-copy" onClick={() => void copyText(shown.code).then((copied) => setShown({ ...shown, copied }))}>
              {c.copyAgain}
            </Button>
            <Button className={BIG} data-testid="onb-open" onClick={() => void openLink(shown.url)}>
              {via === "github" ? c.openAgain : c.openLinkAgain}
            </Button>
          </div>
          <p className="text-2xs text-ink-4">{c.waiting}</p>
          {via === "link" && (
            // the page signs the browser out and back in with the account picked, keeping this Mac's code
            <button type="button" className="self-start text-2xs text-ink-3 underline decoration-ink-4 underline-offset-2 hover:text-ink" data-testid="onb-other-account" onClick={() => void openLink(otherAccount(shown.url))}>
              {c.otherAccount}
            </button>
          )}
        </div>
      )}
      {shown.state === "failed" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-fail" data-testid="onb-error">
            {shown.error}
          </p>
          <div>
            <Button className={BIG} variant="primary" data-testid="onb-retry" onClick={() => (setShown({ state: "asking" }), setTries((n) => n + 1))}>
              {c.newCode}
            </Button>
          </div>
        </div>
      )}
    </Frame>
  )
}

/** The link page asked to let the person pick the account (raea.io /link/?code=…&switch=1): signed in there as someone
 *  else, it signs the browser out and back in with the account picker, keeping this Mac's code. */
export function otherAccount(url: string): string {
  try {
    const u = new URL(url)
    u.searchParams.set("switch", "1")
    return u.href
  } catch {
    return url
  }
}
