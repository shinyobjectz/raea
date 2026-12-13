import { world } from "@/model/data"
import type { FeedRules } from "@/model/curate"
import { Segmented } from "@/ui/primitives"
import { useSettings } from "./store"
import { Empty, Group, Row, SectionHead } from "./ui"

const count = (r: FeedRules) => r.pinned.length + r.muted.length + r.hidden.length

/** Each feed's rules: versions folded or not, and its pins, mutes and hides (made from a card's menu) cleared here. */
export function Feeds() {
  const { settings, rules, setRules, set } = useSettings()
  const projects = world.projects.filter((p) => !settings.archived[p.id])
  return (
    <>
      <SectionHead title="Feeds" hint="Each feed keeps its own rules. Pins, mutes and hides are made from a card's menu and cleared here; whether a feed shows every version is set here or in the feed's own settings." />
      <Group label="Every feed and the Inbox">
        <Row label="Newest" testid="settings-feed-newest" hint={settings.feedNewest === "bottom" ? "At the bottom, over the composer, as a chat reads: older work above it" : "At the top, under the composer: older work below it"}>
          <Segmented
            label="Where the newest is"
            value={settings.feedNewest ?? "top"}
            onChange={(v) => set("feedNewest", v)}
            options={[
              { value: "top", label: "At the top" },
              { value: "bottom", label: "At the bottom" },
            ]}
          />
        </Row>
      </Group>
      {projects.length === 0 && <Empty>No feeds yet. A project starts with its Everything feed.</Empty>}
      {projects.map((p) => (
        <Group key={p.id} label={p.name}>
          {world.feeds
            .filter((f) => f.project === p.id)
            .map((f) => {
              const r = rules(f.id)
              const n = count(r)
              return (
                <Row
                  key={f.id}
                  label={f.name}
                  testid={`settings-feed-${f.id}`}
                  hint={
                    n > 0 ? (
                      <button type="button" className="text-ink-3 underline-offset-2 hover:text-ink hover:underline" onClick={() => setRules(f.id, (x) => ({ ...x, pinned: [], muted: [], hidden: [] }))}>
                        {n} rule{n > 1 ? "s" : ""} · Clear
                      </button>
                    ) : (
                      "No pins, mutes or hides"
                    )
                  }
                >
                  <Segmented
                    label={`${f.name} versions`}
                    value={r.versions}
                    onChange={(v) => setRules(f.id, (x) => ({ ...x, versions: v }))}
                    options={[
                      { value: "latest", label: "Newest" },
                      { value: "all", label: "All versions" },
                    ]}
                  />
                </Row>
              )
            })}
        </Group>
      ))}
    </>
  )
}
