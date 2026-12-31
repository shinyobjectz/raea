---
title: Tooltip
says: The name of whatever the pointer is on.
icon: M4 4h16v9h-6l-2 3-2-3H4zM10 20h4
---
## Use it

```tsx
import { Tooltip } from "@/components/raea/tooltip";

// once, at the end of the page
<Tooltip />

// on anything
<span data-tip="Seen by 3 people">3</span>
<img data-tip="Version 4" data-pic="/v4.jpg" data-tags='[[0, "Opening", "Price"]]' src="/v4-small.jpg" />
```

Every `IconButton` has its `data-tip` already. `data-tags` is a list of a colour, a name and a value. Inside something with `data-tip-side="right"` it stands beside and not under.

## Get it right

- Nobody on a phone or a keyboard sees it. What matters is also in an `aria-label`, or on the page.
- A few words. It's a name, not a place to explain.

## Check it

Point at something near an edge: the whole tip is in sight. Press, and it's gone.
