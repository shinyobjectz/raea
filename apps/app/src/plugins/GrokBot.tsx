import type { ReactNode } from "react"
import Check from "~icons/solar/check-circle-linear"
import Out from "~icons/solar/square-arrow-right-up-linear"
import { cn } from "@/lib/cn"
import { Notice } from "@/settings/ui"
import { Button } from "@/ui/primitives"
import { grokLine, type useGrokBot } from "./data"
import { osWords } from "@/lib/machine"

// Grok Bot's sheet (host/grokbot.ts): where it stands on this computer, and the three steps that put raea in it. Grok Bot
// can't run raea's agents (no ACP, no command line, its agent on a computer of its own), so nothing here starts a
// session: raea stages its skill, and Grok Bot's own links open its Execution setting and a message, filled in for the
// person to send, that has the Bot make the skill. Every link opens in Grok Bot, never in the browser.

export const GROKBOT_OPEN = "grokbot://app/v1/open"
export const GROKBOT_EXEC = "grokbot://app/v1/settings?id=local-execution"
export const GROKBOT_DOWNLOAD = "https://cursor.com/download/bot"

const Head = ({ children }: { children: ReactNode }) => <h3 className="mb-2 flex h-7 items-center px-1 text-2xs font-medium text-ink-4">{children}</h3>

function Step({ n, title, sub, done, action, testid }: { n: number; title: string; sub: ReactNode; done?: boolean; action: ReactNode; testid: string }) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-3.5 py-2.5" data-testid={testid} data-text={done ? "done" : "to do"}>
      <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border text-2xs font-medium tabular-nums", done ? "border-pass/40 text-pass" : "border-line-strong text-ink-3")} aria-hidden>
        {done ? <Check className="size-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-ink">{title}</div>
        <div className="mt-0.5 text-2xs leading-4 break-words text-ink-4">{sub}</div>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  )
}

export function GrokBotBody({ g }: { g: ReturnType<typeof useGrokBot> }) {
  const here = grokLine(g.found)
  const f = g.found
  const installed = !!f?.installed
  const added = g.added ?? (f?.skill ? { dir: f.skill.dir, make: f.skill.make } : null)
  return (
    <>
      <Head>On {osWords("this Mac")}</Head>
      <div className="mb-6 rounded-xl border border-line">
        <div className="flex min-h-14 items-center gap-3 px-3.5 py-2.5" data-testid="grokbot-here" data-text={here.line}>
          <span className={cn("size-1.5 shrink-0 rounded-full", here.ready ? "bg-pass" : "bg-ink-4")} aria-hidden />
          <span className="min-w-0 flex-1 text-xs leading-5 text-ink-2">{here.line}</span>
          {f &&
            (installed ? (
              <Button onClick={() => void g.open(GROKBOT_OPEN)} data-testid="grokbot-open">
                Open Grok Bot <Out className="size-3" />
              </Button>
            ) : (
              <Button variant="primary" onClick={() => void g.open(GROKBOT_DOWNLOAD)} data-testid="grokbot-get">
                Get Grok Bot <Out className="size-3" />
              </Button>
            ))}
        </div>
      </div>
      {g.error && (
        <div className="mb-4">
          <Notice tone="fail" title="Grok Bot" testid="grokbot-error">
            {g.error}
          </Notice>
        </div>
      )}
      <Head>raea in Grok Bot</Head>
      <ol className="divide-y divide-line rounded-xl border border-line" data-testid="grokbot-steps">
        <Step
          n={1}
          testid="grokbot-step-add"
          title={osWords("raea's skill, staged on this Mac")}
          done={!!added}
          sub={added ? <>In <span className="font-mono">{added.dir}</span></> : osWords("This raea's skill, with a line telling the Bot that raea runs on this Mac.")}
          action={
            <Button variant={added ? undefined : "primary"} onClick={() => void g.add()} disabled={g.adding || !installed} data-testid="grokbot-add">
              {g.adding ? "Adding…" : added ? "Add again" : "Add raea"}
            </Button>
          }
        />
        <Step
          n={2}
          testid="grokbot-step-exec"
          title="Execution on this computer, on"
          sub="So the Bot can run raea here. It's in Grok Bot's Settings → Computer."
          action={
            <Button onClick={() => void g.open(GROKBOT_EXEC)} disabled={!installed} data-testid="grokbot-exec">
              Open setting
            </Button>
          }
        />
        <Step
          n={3}
          testid="grokbot-step-make"
          title="The skill, made by the Bot"
          sub="Opens Grok Bot with the message filled in. You send it; the Bot keeps raea's skill as one of its own."
          action={
            <Button onClick={() => added?.make && void g.open(added.make)} disabled={!added?.make || !installed} data-testid="grokbot-make">
              Ask Grok Bot
            </Button>
          }
        />
      </ol>
      <p className="mt-4 px-1 text-2xs leading-4 text-ink-4" data-testid="grokbot-why">
        Grok Bot's agent works on a computer of its own in the cloud, with no ACP or command line raea could start, so it can't run raea's agents. It runs raea on {osWords("this Mac")} through Execution on this computer, as the raea skill tells it. An MCP server added in Grok Bot runs on its computer, not {osWords("this Mac")}.
      </p>
    </>
  )
}
