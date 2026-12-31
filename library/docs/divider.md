---
title: Divider
says: The edge between two panels, to drag.
icon: M4 5h6v14H4zM14 5h6v14h-6zM12 10v4
---
## Use it

```tsx react
import { Divider } from "@/components/raea/divider";

<div style={{ display: "grid", gap: 24, gridTemplateColumns: `minmax(0, 1fr) ${width}px` }}>
  <main />
  <aside style={{ position: "relative" }}>
    <Divider
      label="Width of the comments"
      sizes={[undefined, width]}
      onChange={([, right]) => setWidth(right)}
      onReset={() => setWidth(320)}
    />
  </aside>
</div>
```

```tsx solid
import { Divider } from "@/components/raea/divider";

<div style={{ display: "grid", gap: "24px", "grid-template-columns": `minmax(0, 1fr) ${width()}px` }}>
  <main />
  <aside style={{ position: "relative" }}>
    <Divider
      label="Width of the comments"
      sizes={[undefined, width()]}
      onChange={([, right]) => setWidth(right!)}
      onReset={() => setWidth(320)}
    />
  </aside>
</div>
```

It sits in the 24 pixels before the panel it's in, which has to be `position: relative`. It keeps nothing: give back the size it asks for.

## Get it right

- Remember the width for each person, and leave the divider out where the panels are stacked.
- `least` is the narrowest a panel may get. The widest is up to you.

## Check it

Drag it, move it with the arrow keys, and click it twice: it's back where it was.
