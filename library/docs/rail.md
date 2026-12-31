---
title: Rail
says: A few things that belong together, to go along.
icon: M3 6h6v12H3zM11 6h6v12h-6zM20 6v12
---
## Use it

```tsx react
import { Card } from "@/components/raea/card";
import { Rail } from "@/components/raea/rail";

<Rail title="More like this" count={cuts.length} style={{ "--wide": "200px" } as React.CSSProperties}>
  {cuts.map((c) => <Card key={c.id} title={c.name} kind="tall"><img src={c.still} alt="" /></Card>)}
</Rail>
```

```tsx solid
import { For } from "solid-js";
import { Card } from "@/components/raea/card";
import { Rail } from "@/components/raea/rail";

<Rail title="More like this" count={cuts.length} style={{ "--wide": "200px" }}>
  <For each={cuts}>
    {(c) => <Card title={c.name} kind="tall"><img src={c.still} alt="" /></Card>}
  </For>
</Rail>
```

`--wide` is how wide each one is. With more than four there are buttons to go along by.

## Get it right

- Let the last one in sight be cut off, so it's plain that there's more. Choose `--wide` for that.
- What people must not miss doesn't go in a rail: most never go along to the end.

## Check it

It goes along by touch, by its buttons, and by Tab.
