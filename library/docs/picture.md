---
title: Picture
says: A picture to choose, shown as it will be.
icon: M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 4M15.5 9h.01
---
## Use it

```tsx
import { Picture } from "@/components/raea/picture";

<Picture label="Your photo" round src={me.photo} onChange={upload} />
<Picture label="Logo" src={brand.logo} name="logo" size={96} />
```

In a form it's a file input that goes by its `name`, so it needs no `onChange` there.

## Get it right

- What was chosen is shown at once, from the file itself. Save it in `onChange`, and say so if that fails.
- `round` is for people. Anything else is framed as a logo, on its own ground.

## Check it

Choose a picture, then another: each is shown right away.
