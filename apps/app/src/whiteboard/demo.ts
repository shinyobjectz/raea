// The mock world's whiteboard: what the Director would write in The Ides of March while working out act one, before
// anything is made. Feed items it refers to show as their posters; the arrows say which idea answers which question.
import type { BoardPlan } from "./plan"

export const IDES_IDEAS: BoardPlan = {
  title: "Act one: ideas",
  sections: [
    {
      id: "s-questions",
      title: "Open questions",
      notes: [
        { id: "q-open", text: "How do we open: on Caesar, or on the crowd?", hue: "pink" },
        { id: "q-tone", text: "How dark is the Senate? Thriller or tragedy?", hue: "pink" },
        { id: "q-voice", text: "Does the narrator speak before the first image?", hue: "pink" },
      ],
    },
    {
      id: "s-options",
      title: "Options",
      notes: [
        { id: "o-crowd", text: "Cold open in the Forum crowd, Caesar only heard", hue: "yellow" },
        { id: "o-steps", text: "Start on the Senate steps, the morning after, then flash back", hue: "yellow" },
        { id: "o-omen", text: "The soothsayer first: 'Beware the Ides of March'", hue: "yellow" },
        { id: "o-cool", text: "Cooler columns, less gold: a thriller's palette", hue: "blue" },
      ],
    },
    {
      id: "s-refs",
      title: "References",
      kind: "refs",
      notes: [
        { id: "r-forum2", text: "Cooler columns", item: "i-forum-2" },
        { id: "r-forum", text: "The Forum, key still", item: "i-forum-1" },
        { id: "r-hero", text: "Hero's Journey cut", item: "i-hero" },
      ],
    },
    {
      id: "s-plan",
      title: "Plan",
      kind: "flow",
      notes: [
        { id: "p-1", text: "Pick the opening: crowd or steps", hue: "green" },
        { id: "p-2", text: "@grade: two looks on the Forum still", hue: "green" },
        { id: "p-3", text: "@score: Senate theme under the open", hue: "green" },
        { id: "p-4", text: "You: approve, then it goes to the feed", hue: "gray" },
      ],
    },
  ],
  links: [
    { from: "o-crowd", to: "q-open", label: "answers" },
    { from: "o-cool", to: "q-tone" },
    { from: "o-cool", to: "r-forum2", label: "see" },
  ],
}
