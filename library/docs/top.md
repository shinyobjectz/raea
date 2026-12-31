---
title: Top
says: The top of a page: the way back, what it is called, where you are in it, and what it can do.
icon: M3 4h18v5H3zM6 6.5h.01M3 13h18M3 18h12
---
## Use it

```tsx
import { Button } from "@/components/raea/button";
import { Logo } from "@/components/raea/logo";
import { Segment } from "@/components/raea/segment";
import { Top } from "@/components/raea/top";

<Top
  title="January campaign"
  lead={<Logo src={brand.logo} />}
  onBack={back}
  tabs={<Segment label="View" items={views} value={view} onChange={setView} />}
>
  <Button icon="share">Share</Button>
  <Button kind="main">Approve all</Button>
</Top>
```

## Get it right

- One to a page: `title` is its `<h1>`.
- Give the `solid` buttons an `icon`. With `tabs` they go by it alone where the window is narrow.
- `onBack` goes to where this belongs, which isn't always the page somebody came from.

## Check it

At 390 pixels the tabs are on a line of their own and a long title ends in dots.
