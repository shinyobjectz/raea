// The emoji picker's grid, searched (frimousse, its data on this computer: ./emoji.ts): a project's mark (MarkField) and an
// agent's face (ui/LookPicker.tsx) both pick from it.
import { EmojiPicker } from "frimousse"
import { cn } from "@/lib/cn"
import { resolveEmojiData } from "./emoji"

export function EmojiGrid({ onPick, columns = 11, className, ground = "bg-side" }: { onPick: (emoji: string) => void; columns?: number; className?: string; ground?: string }) {
  return (
    <EmojiPicker.Root resolveEmojiData={resolveEmojiData} columns={columns} onEmojiSelect={({ emoji }) => onPick(emoji)} className={cn("flex h-[232px] flex-col", className)}>
      <EmojiPicker.Search placeholder="Search emoji" className="mb-2 h-8 w-full rounded-md border border-line bg-overlay px-2.5 text-sm text-ink outline-none placeholder:text-ink-4 focus:border-accent/60" />
      <EmojiPicker.Viewport className="relative flex-1 outline-none">
        <EmojiPicker.Loading className="absolute inset-0 grid place-items-center text-2xs text-ink-4">Loading…</EmojiPicker.Loading>
        <EmojiPicker.Empty className="absolute inset-0 grid place-items-center text-2xs text-ink-4">No emoji found</EmojiPicker.Empty>
        <EmojiPicker.List
          className="pb-1 select-none"
          components={{
            CategoryHeader: ({ category, ...props }) => (
              <div {...props} className={cn(ground, "pt-2 pb-1 text-2xs font-medium text-ink-4")}>
                {category.label}
              </div>
            ),
            Row: ({ children, ...props }) => (
              <div {...props} className="flex">
                {children}
              </div>
            ),
            Emoji: ({ emoji, ...props }) => (
              // type="button": inside a form, a plain button would submit it
              <button type="button" {...props} className="grid size-9 place-items-center rounded-md text-lg data-[active]:bg-hover">
                {emoji.emoji}
              </button>
            ),
          }}
        />
      </EmojiPicker.Viewport>
    </EmojiPicker.Root>
  )
}
