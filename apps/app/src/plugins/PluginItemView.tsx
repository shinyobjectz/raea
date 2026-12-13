import Plug from "~icons/solar/plug-circle-linear"
import { world } from "@/model/data"
import type { PluginItem } from "@/model/types"
import { EmptyNote } from "@/ui/EmptyState"
import { contributions, useInstalled } from "./installed"
import { PluginFrame } from "./PluginFrame"

/** plugin: an item a plugin draws (its "item" contribution), with the JSON the agent posted as its data. When the
 *  plugin isn't installed here, or is off, the item says which plugin it needs instead. */
export function PluginItemView({ item }: { item: PluginItem }) {
  const { plugins, loaded } = useInstalled()
  const c = contributions(plugins, "item").find((x) => x.plugin === item.plugin && x.id === item.view)
  const project = { id: item.project, name: world.projects.find((p) => p.id === item.project)?.name ?? item.project }
  if (!c)
    return (
      <div className="grid flex-1 place-items-center bg-stage p-6" data-testid="plugin-item-missing">
        {loaded && <PluginMissing name={item.plugin} view={item.view} installed={plugins.some((p) => p.name === item.plugin)} />}
      </div>
    )
  // full bleed, as an agent's artifact is (Shane 11-10: "all artifacts should just be full bleed")
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-ground">
      <PluginFrame c={c} project={project} item={item} data={item.data} className="size-full overflow-hidden bg-ground" />
    </div>
  )
}

function PluginMissing({ name, view, installed }: { name: string; view: string; installed: boolean }) {
  return (
    <div className="max-w-md">
      <EmptyNote icon={Plug}>
        {installed ? `${name} is installed but off, or has no ${view}: turn it on in Plugins to see this item.` : `This item is drawn by the plugin ${name}, which isn't installed here.`}{" "}
        <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => void (location.hash = "#/connections")}>
          Open Plugins
        </button>
      </EmptyNote>
    </div>
  )
}
