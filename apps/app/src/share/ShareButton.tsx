import { useState } from "react"
import { Popover } from "radix-ui"
import ShareIcon from "~icons/solar/share-linear"
import type { Item } from "@/model/types"
import { useStore } from "@/store"
import { IconButton, Segmented } from "@/ui/primitives"
import { rootOf, sharedFile } from "./agent"
import { LinkPanel } from "./LinkPanel"
import { People } from "./People"

// The Share button at the top right of a feed item (Shane 11-11): a review link to the item for anyone outside raea
// (Pro and Team), and the project's people for those who work in it (Team). An item with nothing to play (a game, a
// page) has no review link, so it opens on People.

type Tab = "link" | "people"

export function ShareButton({ item }: { item: Item }) {
  const { items } = useStore()
  const path = sharedFile(item)
  const [tab, setTab] = useState<Tab>(path ? "link" : "people")
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        {/* its icon: the word waits in the tooltip (11-16; Export beside it keeps its word, Shane 11-12) */}
        <IconButton label="Share: a review link, or people" className="data-[state=open]:bg-selected data-[state=open]:text-ink" data-testid="share-button">
          <ShareIcon />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          // focus goes to the panel itself, not its first tab (which drew a ring on every open); Tab enters it from there
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            ;(e.currentTarget as HTMLElement | null)?.focus()
          }}
          tabIndex={-1}
          className="z-50 flex outline-none max-h-[min(36rem,var(--radix-popover-content-available-height))] w-[min(23rem,calc(100vw-24px))] flex-col gap-3 overflow-y-auto rounded-xl border border-line-strong bg-overlay p-3.5 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.7)]"
          data-testid="share-panel"
        >
          {path && (
            <div className="self-start">
              <Segmented<Tab>
                label="Share"
                value={tab}
                onChange={setTab}
                testid="share-tab"
                options={[
                  { value: "link", label: "Review link" },
                  { value: "people", label: "People" },
                ]}
              />
            </div>
          )}
          {tab === "link" && path ? <LinkPanel item={item} root={rootOf(item, items)} path={path} /> : <People project={item.project} testid="share-people" />}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
