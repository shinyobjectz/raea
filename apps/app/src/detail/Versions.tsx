// An item's versions as one dropdown in the detail header (Shane 11-09: "make verisoning a dropdown copoinent"): the
// button names the version open ("v5 of 5"), and the menu lists every version, newest first, with when each was
// posted; picking one opens it. It replaces a row of v1 … vN buttons, which grew with every version and pushed the
// header's own controls off.
import { DropdownMenu } from "radix-ui"
import Check from "~icons/solar/check-read-linear"
import Down from "~icons/solar/alt-arrow-down-linear"
import CompareIcon from "~icons/solar/square-transfer-horizontal-linear"
import { ago } from "@/lib/format"
import { copy, copyRef, ObjectMenu, type Acts } from "@/menus/ObjectMenu"
import type { Item } from "@/model/types"
import { menu, menuRow } from "@/shell/rows"

/** `chain` is oldest first, `current` among them. `compare`: this version beside the one before, a row in the same menu
 *  (11-16: it was a button of its own in the header, for what is a thing about versions), its icon on the button while on. */
export function Versions({ chain, current, onOpen, compare }: { chain: Item[]; current: string; onOpen: (id: string) => void; compare?: { on: boolean; toggle: () => void } }) {
  const at = chain.findIndex((v) => v.id === current)
  const shown = chain[at]
  const go = (i: number) => chain[i] && i !== at && { run: () => onOpen(chain[i].id) }
  // a right-click on the button steps through them without opening the list (menus/catalog.ts "version")
  const acts: Acts = { newest: go(chain.length - 1), previous: go(at - 1), next: go(at + 1), "copy-id": copy(current, "Copied the ID"), "copy-ref": shown && copyRef({ kind: "version", name: `${shown.title} (v${at + 1} of ${chain.length})`, id: current, project: shown.project, item: current }) }
  return (
    <ObjectMenu surface="version" acts={acts} className="shrink-0">
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label="Versions"
        className="tabular flex h-6 shrink-0 items-center gap-1 rounded-md border border-line px-1.5 font-mono text-2xs text-ink-2 outline-none hover:bg-hover hover:text-ink data-[state=open]:bg-hover"
        data-testid="versions"
        data-count={chain.length}
        data-current={at + 1}
        data-comparing={compare?.on || undefined}
      >
        {compare?.on && <CompareIcon className="size-3 text-accent" />}
        v{at + 1}
        <Down className="size-3 text-ink-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={12} className={`${menu} min-w-40 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto`}>
          <DropdownMenu.Label className="px-2 py-1 text-2xs text-ink-4">Versions</DropdownMenu.Label>
          {chain
            .map((v, i) => ({ v, n: i + 1 }))
            .reverse()
            .map(({ v, n }) => (
              <DropdownMenu.Item key={v.id} className={menuRow} onSelect={() => v.id !== current && onOpen(v.id)} data-testid={`version-${n}`} data-current={v.id === current || undefined}>
                <span className="tabular w-6 font-mono text-ink">v{n}</span>
                <span className="flex-1 truncate text-ink-4">{v.when ? ago(v.when) : ""}</span>
                {v.id === current && <Check />}
              </DropdownMenu.Item>
            ))}
          {compare && at > 0 && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-line" />
              <DropdownMenu.CheckboxItem className={menuRow} checked={compare.on} onSelect={compare.toggle} data-testid="compare-toggle">
                <CompareIcon />
                <span className="flex-1">Compare with v{at}</span>
                {compare.on && <Check />}
              </DropdownMenu.CheckboxItem>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    </ObjectMenu>
  )
}
