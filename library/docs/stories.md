---
title: Stories
says: Every project in a row of pictures, each saying what it's waiting for.
icon: M3 5h7v14H3zM13.5 7H17v10h-3.5M20.5 9v6
---
## Use it

```tsx
import { Stories, Story } from "@/components/raea/stories";

<Stories aria-label="Projects">
  <Story
    title="January"
    still="/a.jpg"
    video="/a.mp4"
    note="3 to review"
    tone="you"
    progress={{ approved: 5, review: 3 }}
    onOpen={open}
  />
  <Story title="Spring launch" note="Being made" busy />
</Stories>
```

`progress` says how many versions stand where, as in the matrix, and is drawn as a bar.

`StoryButton` is a card in the same row that isn't a project, as the one that begins a new one.

## Get it right

- Put what waits for the person who's looking first.
- Give the project's own newest picture. If there's none yet, leave `still` out and don't use a stand-in.

## Check it

Point at a project with a video: it plays, and stops when you leave. Tab reaches every project, and Enter opens it.
