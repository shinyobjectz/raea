---
title: Canvas
says: Something larger than the page, to drag about and come closer to.
icon: M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9.5 9.5h5v5h-5z
---
## Use it

```tsx react
import { Canvas } from "@/components/raea/canvas";

<div style={{ height: 480 }}>
  <Canvas width={1200} height={600} picking={picking} onPick={open} onBox={select}>
    <div data-part="hook" style={{ position: "absolute", left: 80, top: 120 }}>The hook</div>
  </Canvas>
</div>
```

```tsx solid
import { Canvas } from "@/components/raea/canvas";

<div style={{ height: "480px" }}>
  <Canvas width={1200} height={600} picking={picking()} onPick={open} onBox={select}>
    <div data-part="hook" style={{ position: "absolute", left: "80px", top: "120px" }}>The hook</div>
  </Canvas>
</div>
```

It fills what it is in, which needs a height. What's on it has its own place, in pixels. While `picking`, a press picks what has a `data-part` and a drag draws a box.

## Get it right

- `clear` is how much of each side something of yours floats over, so nothing is hidden under it.
- Everything on it must also be reached another way: a canvas is hard to use without a pointer. The arrow keys move it, from the buttons at the bottom or any button on it.

## Check it

It fits what's on it until somebody moves it, and the middle button at the bottom fits it again. Two fingers bring it closer.
