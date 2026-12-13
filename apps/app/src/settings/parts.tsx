// raea.app's parts of the one Settings (11-26, Shane: "radical simplicity ... if a user wants to see everything from
// something they can look but it should be consistent and super simple"). raea cloud's dashboard draws the page
// (board-simple settings.js): six short sections, and a detail page a press away for anything with more behind it.
// It mounts these into its own sections and detail pages (v3/places.tsx: "settings:<id>"), so every row on the page is
// one row (ui.tsx Row, the dashboard's markup).
import { AccountPart } from "./Account"
import { Appearance } from "./Appearance"
import { ComputersDetail } from "./Computers"
import { ImproveRaea, ReportProblem, Troubleshooting } from "./Debugging"
import { Help } from "./Help"
import { PlanDetail } from "./Plan"
import { PeopleOnProjects } from "./Sharing"
import { Storage } from "./Storage"
import { ThisComputer } from "./ThisComputer"
import { YourAI } from "./YourAI"

/** the first view's sections, in their order (the dashboard draws Workspace itself, between Your AI and Appearance) */
export const SECTIONS = ["account", "computer", "ai", "workspace", "appearance", "help"] as const
export type SectionPart = Exclude<(typeof SECTIONS)[number], "workspace">
/** the detail pages the app draws */
export const DETAILS = ["plan", "computers", "storage", "report", "improve", "troubleshooting", "people-on-projects"] as const
export type DetailPart = (typeof DETAILS)[number]
export type PartId = SectionPart | DetailPart

export function SettingsPart({ id }: { id: PartId }) {
  switch (id) {
    case "account":
      return <AccountPart />
    case "computer":
      return <ThisComputer />
    case "ai":
      return <YourAI />
    case "appearance":
      return <Appearance />
    case "help":
      return <Help />
    case "plan":
      return <PlanDetail />
    case "computers":
      return <ComputersDetail />
    case "storage":
      return <Storage />
    case "report":
      return <ReportProblem />
    case "improve":
      return <ImproveRaea />
    case "troubleshooting":
      return <Troubleshooting />
    case "people-on-projects":
      return <PeopleOnProjects />
  }
}
