---
title: Card
says: One of a few things that go by a picture: what it looks like, over what it is called.
icon: M5 3h14v12H5zM5 19h9
---
## Use it

```tsx
import { Card, Cards } from "@/components/raea/card";

<Cards>
  <Card title="Shot list" note="Fri" kind="tall" onOpen={open} value={picked} onChange={setPicked}>
    <img src="/shot.jpg" alt="" />
  </Card>
</Cards>
```

With both `onOpen` and `onChange` a press opens it, and a tick in its corner picks it. With `onChange` alone, a press anywhere picks it. `--least` on `Cards` is how narrow one may get.

## Get it right

- Use cards where the picture is what people know it by, and rows where the name is.
- One `kind` to a grid.

- The tick is read aloud as "Pick" and the title. `words.pick` says it another way.

## Check it

Pick one: the ticks of the others stay in sight, so picking a second is easy. At 320 pixels there are two side by side.
