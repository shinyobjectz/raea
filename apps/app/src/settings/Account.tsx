import { useEffect, useState } from "react"
import UserIcon from "~icons/solar/user-circle-linear"
import { api, DEVICE, keepToken, WEB } from "@/host"
import { Button } from "@/ui/primitives"
import { osWords } from "@/lib/machine"
import { ComputersRow } from "./Computers"
import { PlanRow } from "./Plan"
import { host, InlineConfirm, Notice, Row, Skeleton } from "./ui"

// Settings › Account and plan (11-26, one Settings): who is signed in to raea on this computer, with Sign out; the plan;
// and the computers in the account. Signing in is the app's way in (onboarding/Onboarding.tsx: raea.io's sign-in),
// never a code here. The page never holds a token: the host keeps them in the keychain.

type AuthState =
  | { state: "signed-out" }
  | { state: "waiting"; code: string; url: string; expires: number }
  | { state: "signed-in"; account: { user: { email: string; login: string }; device: string } }
  | { state: "failed"; error: string }

const auth = (op: "start" | "status" | "signout" | "cancel") => host<AuthState>("/host/auth", { op })

/** the person's initial on a tile, for their account's row */
const Initial = ({ of }: { of: string }) => <b className="text-[12px]">{(of[0] ?? "·").toUpperCase()}</b>

/** The account's three rows: who, the plan, the computers. In the web app (and on the iPad) the account is this
 *  browser's own sign-in with raea-api, not the Mac the page is reaching. */
export function AccountPart() {
  const [who, setWho] = useState<string | null | undefined>(undefined)
  return (
    <div className="set" data-testid="settings-account">
      {WEB ? <WebAccount /> : <HostAccount onWho={setWho} />}
      {(WEB || who) && <PlanRow />}
      {!WEB && who && <ComputersRow />}
    </div>
  )
}
/** the v2 page's Account section */
export const Account = AccountPart

function WebAccount() {
  const [me, setMe] = useState<{ email: string } | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [down, setDown] = useState<string>()
  useEffect(() => {
    api("/auth/me").then(
      async (r) => setMe(r.ok ? ((await r.json()) as { user: { email: string } }).user : null),
      (e: Error) => setDown(e.message),
    )
  }, [])
  const signOut = async () => {
    setBusy(true)
    try {
      const r = await api("/auth/signout", { method: "POST" })
      if (!r.ok) throw new Error(`raea didn't sign this browser out (${r.status})`)
      if (DEVICE) keepToken(null)
      location.assign(location.origin + location.pathname)
    } catch (e) {
      setDown((e as Error).message)
      setBusy(false)
    }
  }
  if (me === undefined && !down) return <Skeleton rows={1} testid="account-loading" />
  return (
    <Row
      icon={<Initial of={me?.email ?? "·"} />}
      label={me?.email ?? "Signed in"}
      hint={down ?? (confirm ? "Sign out of raea in this browser? Your computers stay signed in." : "Signed in")}
      tone={down ? "fail" : undefined}
      testid="account-signed-in"
      text={me?.email ?? ""}
      q="account sign out email"
    >
      {confirm ? <InlineConfirm ok="Sign out" busy={busy} onOk={() => void signOut()} onCancel={() => setConfirm(false)} testid="sign-out-confirm" /> : <Button onClick={() => setConfirm(true)} data-testid="sign-out">Sign out</Button>}
    </Row>
  )
}

function HostAccount({ onWho }: { onWho: (email: string | null) => void }) {
  const [now, setNow] = useState<AuthState | null>(null)
  const [down, setDown] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const run = (op: "status" | "signout") => {
    if (op !== "status") setBusy(true)
    return auth(op)
      // signed out: raea.app goes back to its way in (onboarding/Onboarding.tsx)
      .then((s) => (setNow(s), setDown(undefined), op === "signout" && window.dispatchEvent(new Event("raea:signed-out"))), (e: Error) => setDown(e.message))
      .finally(() => (setBusy(false), setConfirm(false)))
  }
  useEffect(() => void run("status"), [])
  useEffect(() => onWho(now?.state === "signed-in" ? now.account.user.email : now ? null : null), [now, onWho])

  if (down && !now)
    return (
      <div className="px-4 py-3">
        <Notice tone="fail" title="Can't reach raea on this computer" action={<Button onClick={() => void run("status")}>Try again</Button>} testid="account-down">
          {down}
        </Notice>
      </div>
    )
  if (!now) return <Skeleton rows={1} testid="account-loading" />

  if (now.state === "signed-in") {
    const { user } = now.account
    return (
      <Row
        icon={<Initial of={user.email} />}
        label={user.email}
        hint={down ?? (confirm ? osWords("Sign out of raea on this Mac? Your projects stay here and in raea's cloud.") : "Signed in")}
        tone={down ? "fail" : undefined}
        testid="account-signed-in"
        text={`${user.login} ${user.email}`}
        q="account sign out email"
      >
        {confirm ? <InlineConfirm ok="Sign out" busy={busy} onOk={() => void run("signout")} onCancel={() => setConfirm(false)} testid="sign-out-confirm" /> : <Button onClick={() => setConfirm(true)} data-testid="sign-out">Sign out</Button>}
      </Row>
    )
  }
  return (
    <Row
      icon={<UserIcon />}
      label="Not signed in"
      hint={now.state === "failed" ? `Couldn't sign in: ${now.error}` : "Sign in to sync projects and share review links"}
      tone={now.state === "failed" ? "fail" : undefined}
      testid="account-signed-out"
      q="account sign in"
    >
      {/* the app's way in (onboarding/Onboarding.tsx): raea.io's sign-in, as a first run has it */}
      <Button variant="primary" onClick={() => window.dispatchEvent(new Event("raea:sign-in"))} data-testid="sign-in">
        Sign in
      </Button>
    </Row>
  )
}
