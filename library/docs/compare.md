---
title: Compare
says: The same frame before and after a change, with a line to drag between them.
icon: M4 5h16v14H4zM12 3v18M7 10l-1.5 2L7 14M17 10l1.5 2-1.5 2
---
## Use it

```tsx
import { Compare } from "@/components/raea/compare";

<Compare
  before="/v1.jpg"
  after="/v2.jpg"
  value={at}
  onChange={setAt}
  words={{ before: "Version 1", after: "Version 2" }}
/>
```

`value` is where the line is, from 0 to 100. Begin at 50.

## Get it right

- Take both pictures at the same moment. If the change moved things in time, find the matching moment in the new version.
- Put what was asked for beside it, so whoever approves can see whether it was done.

## Check it

Drag from one side to the other: nothing moves but the line and the change. The arrow keys move it too.
