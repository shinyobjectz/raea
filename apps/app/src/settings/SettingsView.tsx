import { useCallback, useEffect, useRef, useState, type ComponentType } from "react"
import AccountIcon from "~icons/solar/user-circle-linear"
import FingerprintIcon from "~icons/brand/fingerprint"
import AgentsIcon from "~icons/solar/cpu-bolt-linear"
import PlanIcon from "~icons/solar/card-linear"
import GeneralIcon from "~icons/solar/settings-linear"
import FeedsIcon from "~icons/solar/list-linear"
import ProjectsIcon from "~icons/solar/archive-linear"
import DebugIcon from "~icons/solar/bug-linear"
import StorageIcon from "~icons/solar/server-square-linear"
import LinkIcon from "~icons/solar/link-round-linear"
import ShareIcon from "~icons/solar/share-linear"
import { cn } from "@/lib/cn"
import { Account } from "./Account"
import { Agents } from "./Agents"
import { Connections } from "./Connections"
import { Debugging } from "./Debugging"
import { Feeds } from "./Feeds"
import { Plan } from "./Plan"
import { Projects } from "./Projects"
import { Sharing } from "./Sharing"
import { Storage } from "./Storage"
import { Appearance } from "./Appearance"
import { ThisComputer } from "./ThisComputer"
import { Group, SectionHead } from "./ui"
import { Update } from "./Update"
import { ResizeEdge, usePanelWidth } from "@/ui/resize"

// Settings: a section list on the left, one section at a time on the right. #/settings/<section> opens at a section
// (blitz/screens.tsv captures them); App's route reads only #/settings, so the section is this view's own.

// Libraries left Settings for the Library (library/Hub.tsx, 11-11), with the review links: they're where media lives,
// not a setting
export type SectionId = "account" | "agents" | "plan" | "sharing" | "connections" | "general" | "feeds" | "projects" | "storage" | "debugging"

const ALL_SECTIONS: { id: SectionId; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: "account", label: "Account", icon: AccountIcon },
  { id: "agents", label: "Agents", icon: AgentsIcon },
  { id: "plan", label: "Plan", icon: PlanIcon },
  { id: "sharing", label: "Sharing", icon: ShareIcon },
  { id: "connections", label: "Plugins", icon: LinkIcon },
  { id: "general", label: "General", icon: GeneralIcon },
  { id: "feeds", label: "Feeds", icon: FeedsIcon },
  { id: "projects", label: "Projects", icon: ProjectsIcon },
  { id: "storage", label: "Storage", icon: StorageIcon },
  { id: "debugging", label: "Debugging", icon: DebugIcon },
]

/** the section the address names under base (#/settings/<section>), else the first */
const fromHash = (base: string, sections: typeof ALL_SECTIONS): SectionId => {
  const id = location.hash.startsWith(`${base}/`) ? (location.hash.split("/")[2] as SectionId | undefined) : undefined
  return sections.some((s) => s.id === id) ? id! : sections[0].id
}

/** v2's General: what the one Settings (11-26) has under This Mac and Appearance */
function General({ inPage }: { inPage?: boolean }) {
  return (
    <>
      <SectionHead title="General" />
      <Group>
        <Update />
      </Group>
      {inPage && (
        <section className="set-group">
          <ThisComputer />
        </section>
      )}
      <section className="set-group">
        <Appearance />
      </section>
    </>
  )
}

/** Every setting in one place. Settings belong to the person and this browser; agents never read them. */
/** base: the address it lives at (v3's rail opens it at #/app: raea cloud's #/settings is the workspace's).
 *  only: the sections it shows (v3 leaves out what moved to raea cloud's pages: agents, feeds, projects, and
 *  Connections, a page of its own). inPage: drawn in a page that has its own title and its own Fingerprints (v3), so
 *  neither is drawn here */
export function SettingsView({ base = "#/settings", only, inPage, flat }: { base?: string; only?: SectionId[]; inPage?: boolean; flat?: boolean } = {}) {
  const SECTIONS = only ? ALL_SECTIONS.filter((s) => only.includes(s.id)) : ALL_SECTIONS
  const [section, setSection] = useState<SectionId>(() => fromHash(base, SECTIONS))
  const pane = useRef<HTMLDivElement>(null)
  const nav = usePanelWidth("settings-nav", 192, 160, 360)
  const show = useCallback((id: SectionId) => {
    setSection(id)
    pane.current?.scrollTo?.({ top: 0 })
    try {
      history.replaceState(null, "", `${base}/${id}`)
    } catch {
      // no history here: the section still shows, only the address doesn't follow
    }
  }, [])
  // the sidebar's picture (openAccount) opens Account, also when Settings is already open at another section
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<SectionId>).detail
      if (SECTIONS.some((x) => x.id === id)) show(id)
    }
    window.addEventListener("raea:settings-section", on)
    return () => window.removeEventListener("raea:settings-section", on)
  }, [show])
  // a link to another section while Settings is open (an agent's, one pasted, Back and Forward) opens that section; the
  // nav's own presses replace the address, which fires no hashchange
  useEffect(() => {
    const on = () => location.hash.startsWith(`${base}/`) && setSection(fromHash(base, SECTIONS))
    window.addEventListener("hashchange", on)
    return () => window.removeEventListener("hashchange", on)
  }, [])
  // the sidebar's "N archived" (openArchives) scrolls to #archives: here, that opens Projects
  const archives = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = archives.current
    if (el) el.scrollIntoView = () => show("projects")
  }, [show])

  // flat: every section one after another, no list beside them, inside raea cloud's own Settings page (v3: one Settings
  // for the workspace and the app, 11-26, Shane: "consolidate settings between workspace settings and the desktop
  // settings ... we want only one")
  if (flat) {
    const go = (id: SectionId) => document.querySelector(`[data-app-sec="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })
    return (
      <div className="space-y-12" data-testid="settings" data-flat="">
        {SECTIONS.map(({ id }) => (
          <div key={id} data-app-sec={id} data-testid={`settings-${id}`}>
            {id === "account" && <Account />}
            {id === "agents" && <Agents />}
            {id === "plan" && <Plan toAccount={() => go("account")} />}
            {id === "sharing" && <Sharing />}
            {id === "connections" && <Connections />}
            {id === "general" && <General inPage={inPage} />}
            {id === "feeds" && <Feeds />}
            {id === "projects" && <Projects />}
            {id === "storage" && <Storage toPlan={() => go("plan")} />}
            {id === "debugging" && <Debugging />}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col" data-testid="settings" data-text={section}>
      <header data-drag-region className="flex h-12 shrink-0 items-center border-b border-line px-6" hidden={inPage}>
        <h1 className="text-sm font-medium">Settings</h1>
        <span id="archives" ref={archives} hidden />
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="relative flex shrink-0" style={{ width: nav.width }}>
          <ResizeEdge panel={nav} side="right" label="Resize settings sections" />
        <nav aria-label="Settings sections" className="w-full space-y-px overflow-y-auto border-r border-line px-2 py-4">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              onClick={() => show(id)}
              data-testid={`settings-nav-${id}`}
              className={cn(
                "flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-xs text-ink-3 transition-colors duration-150 outline-none hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent",
                section === id && "bg-selected text-ink hover:bg-selected",
              )}
            >
              <Icon className={cn("size-4 shrink-0", section === id ? "text-ink-2" : "text-ink-4")} />
              {label}
            </button>
          ))}
          {/* the Fingerprint page, from here: the rail's door went to Connections (Shane 11-15: "fingerprints ... could just
              be in settings") */}
          <a hidden={inPage} href="#/fingerprint" onClick={(e) => (e.preventDefault(), (location.hash = "#/fingerprint"))} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-xs text-ink-3 transition-colors duration-150 outline-none hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent" data-testid="settings-nav-fingerprint">
            <FingerprintIcon className="size-4 shrink-0 text-ink-4" />
            Fingerprint
          </a>
        </nav>
        </div>
        <div ref={pane} className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[680px] px-10 py-10" data-testid={`settings-${section}`}>
            {section === "account" && <Account />}
            {section === "agents" && <Agents />}
            {section === "plan" && <Plan toAccount={() => show("account")} />}
            {section === "sharing" && <Sharing />}
            {section === "connections" && <Connections />}
            {section === "general" && <General inPage={inPage} />}
            {section === "feeds" && <Feeds />}
            {section === "projects" && <Projects />}
            {section === "storage" && <Storage toPlan={() => show("plan")} />}
            {section === "debugging" && <Debugging />}
          </div>
        </div>
      </div>
    </div>
  )
}
