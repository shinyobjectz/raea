---
title: Thumb
says: A small picture that stands for a video or a file.
icon: M7 3h10v18H7zM10.5 9.5v5l4-2.5z
---
## Use it

```tsx
import { Thumb } from "@/components/raea/thumb";

<Thumb src={cut.still} />
<Thumb icon="file" size={32} />
```

`size` is how tall it is. It's three quarters as wide.

## Get it right

- Give it a small picture. It shows 48 pixels, so a full frame is wasted on it.
- `label` is only for a picture that says something the words beside it don't.

## Check it

Without a `src` there's an icon on a plain ground, and nothing moves once the picture is there.
