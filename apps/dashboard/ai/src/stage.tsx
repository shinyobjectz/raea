// What Ideate's stage takes from the dashboard's AI kit (12-02): the run tree, showing a view's maker at work, step by
// step with its time, on the stage while the view is made. Bundled on its own (build-stage.ts ->
// vendor/ai-stage/stage.js), so the Chat page's bundle is left as it is; its classes are styled by
// vendor/ai/ai.css under .ai-root, as everywhere else.
//   runTree(el, props)   draws (or draws again) the tree into el
//   thinkMap(el, props)  the agent's thinking as a map: the ideas, audiences, tensions and questions it's weighing and
//                        how they join, kept apart from the work it makes
//   unmount(el)
import { createRoot, type Root } from "react-dom/client"
import { RunTree, type RunTreeProps } from "@/kit/runtree"
import { ThoughtMap, type Thought, type ThoughtLink } from "@/kit/thoughtmap"

const roots = new WeakMap<Element, Root>()

export function runTree(el: Element, props: RunTreeProps) {
  let r = roots.get(el)
  if (!r) {
    r = createRoot(el)
    roots.set(el, r)
  }
  r.render(
    <div className="ai-root">
      <RunTree {...props} />
    </div>,
  )
}

/** the kinds of thought, in the legend's order: each its own colour, the same whichever are on the map */
const THOUGHT_KINDS = [
  { id: "idea", color: "#2f7de1", label: "Idea", plural: "Ideas" },
  { id: "audience", color: "#e8622c", label: "Audience", plural: "Audiences" },
  { id: "tension", color: "#1faa77", label: "Tension", plural: "Tensions" },
  { id: "question", color: "#e5a00d", label: "Question", plural: "Questions" },
  { id: "reference", color: "#8b5cf6", label: "Reference", plural: "References" },
  { id: "constraint", color: "#0d9488", label: "Constraint", plural: "Constraints" },
]
const LINKS = [
  { id: "supports", label: "Supports", inverse: "Supported by" },
  { id: "answers", label: "Answers", inverse: "Answered by" },
  { id: "against", label: "Pulls against", inverse: "Pulled against by" },
  { id: "needs", label: "Needs", inverse: "Needed by" },
  { id: "from", label: "Comes from", inverse: "Leads to" },
]

export function thinkMap(el: Element, props: { thoughts: Thought[]; links: ThoughtLink[]; height?: string }) {
  let r = roots.get(el)
  if (!r) {
    r = createRoot(el)
    roots.set(el, r)
  }
  r.render(
    <div className="ai-root">
      <ThoughtMap kinds={THOUGHT_KINDS.filter((k) => props.thoughts.some((t) => t.kind === k.id))} words={LINKS} title="What I'm thinking" findLabel="Find a thought" {...props} />
    </div>,
  )
}

export function unmount(el: Element) {
  roots.get(el)?.unmount()
  roots.delete(el)
}
