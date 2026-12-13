// A small app: something you use rather than watch. Your AI makes these when a question is easier to answer by
// trying than by reading: pick a colour, compare two cuts, set a budget. This one mixes a colour for a brand. It is a
// React file; change it here, or ask your AI to ("add a fourth colour", "show the hex codes bigger").
import { useState } from "react"

const START = [
  { name: "Ink", value: "#1b1d24" },
  { name: "Paper", value: "#f4efe6" },
  { name: "Accent", value: "#ff5a36" },
]

export default function Mixer() {
  const [colours, setColours] = useState(START)
  const set = (i: number, value: string) => setColours((c) => c.map((x, j) => (j === i ? { ...x, value } : x)))
  return (
    <main className="min-h-dvh bg-ground p-8 text-ink">
      <h1 className="text-lg font-semibold tracking-tight">Mix your brand's colours</h1>
      <p className="mt-1 text-sm text-ink-3">Press a swatch to change it. The card below shows how they sit together.</p>
      <div className="mt-6 grid grid-cols-3 gap-4">
        {colours.map((c, i) => (
          <label key={c.name} className="flex cursor-pointer flex-col gap-2 rounded-xl border border-line p-3 hover:border-line-strong">
            <span className="h-16 rounded-lg" style={{ background: c.value }} />
            <span className="flex items-center justify-between text-sm">
              {c.name}
              <span className="font-mono text-xs text-ink-3">{c.value}</span>
            </span>
            <input type="color" value={c.value} onChange={(e) => set(i, e.target.value)} className="sr-only" />
          </label>
        ))}
      </div>
      <div className="mt-6 rounded-xl p-6" style={{ background: colours[1].value, color: colours[0].value }}>
        <p className="text-xl font-bold">Fresh bread, every morning</p>
        <p className="mt-1 text-sm opacity-70">A sample card in your colours.</p>
        <span className="mt-4 inline-block rounded-md px-3 py-1.5 text-sm font-medium" style={{ background: colours[2].value, color: colours[1].value }}>
          Order now
        </span>
      </div>
    </main>
  )
}
