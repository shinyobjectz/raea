// Settings › Help (11-26, one Settings; was Debugging): the tour, this raea's version and its updates, and the way to
// Report a problem, Help improve raea and Troubleshooting (their pages: Debugging.tsx).
import TourIcon from "~icons/solar/play-circle-linear"
import BugIcon from "~icons/solar/chat-square-question-mark-linear"
import HeartIcon from "~icons/solar/hand-heart-linear"
import ToolsIcon from "~icons/solar/settings-minimalistic-linear"
import { WEB } from "@/host"
import { useTourReady } from "@/onboarding/Tour"
import { Button } from "@/ui/primitives"
import { shareWord, useShare } from "./Debugging"
import { Row } from "./ui"
import { Update } from "./Update"

export function Help() {
  const { share } = useShare()
  // shown once the film is published (Tour.tsx); never on the web, where there's no tour
  const tour = useTourReady()
  return (
    <div className="set" data-testid="settings-help">
      {tour && (
        <Row icon={<TourIcon />} label="Watch the tour" hint="A look around raea, about four minutes" testid="settings-tour" q="tour intro guide">
          <Button onClick={() => window.dispatchEvent(new CustomEvent("raea:tour"))} data-testid="settings-tour-go">Watch</Button>
        </Row>
      )}
      <Update />
      {!WEB && <Row icon={<BugIcon />} label="Report a problem" hint="We reply to your account's email" go="#/settings/report" q="bug report feedback" testid="settings-report" />}
      {!WEB && <Row icon={<HeartIcon />} label="Help improve raea" value={shareWord(share)} go="#/settings/improve" q="usage statistics crash reports telemetry" testid="settings-improve" />}
      <Row icon={<ToolsIcon />} label="Troubleshooting" hint="Details to send us, and resetting settings" go="#/settings/troubleshooting" q="diagnostics log reset ids version" testid="settings-troubleshooting" />
    </div>
  )
}
