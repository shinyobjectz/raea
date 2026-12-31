---
title: Face
says: A person, or whoever else does something.
icon: M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20a7.5 7.5 0 0 1 15 0
---
## Use it

```tsx
import { Face, Faces } from "@/components/raea/face";

<Face photo={maya.photo} label="Maya" size={32} />
<Face><img src="/robot.svg" alt="" /></Face>
<Faces items={watching} most={3} />
```

Without a `photo` there's a plain figure, or what's inside it: a drawing for an agent, say.

## Get it right

- Give it a `label` only where the name isn't written beside it, or it's read twice.
- It never shows initials, because two people often share them.

## Check it

A photo that isn't square still fills the circle, with the face in it.
