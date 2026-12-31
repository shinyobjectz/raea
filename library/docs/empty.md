---
title: Empty
says: Nothing is here yet: why, and what would change that.
icon: M5 5h14v14H5zM9 12h6
---
## Use it

```tsx
import { Button } from "@/components/raea/button";
import { Empty } from "@/components/raea/empty";

<Empty action={<Button kind="main" icon="plus" onClick={begin}>New project</Button>}>
  A project keeps every version of a video, with what people said of it.
</Empty>
```

## Get it right

- Say what will be here and how it gets here. "No data" says neither.
- Tell apart that there's nothing yet from that nothing was found. The second needs a way to clear the search.

## Check it

Open the page as somebody new: they can tell what to do first.
