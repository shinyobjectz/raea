---
title: Icon
says: A small picture that goes by a name.
icon: M12 3l2.6 6.1 6.4.5-4.9 4.2 1.5 6.4L12 16.8l-5.6 3.4 1.5-6.4L3 9.6l6.4-.5z
---
## Use it

```tsx
import { Icon } from "@/components/raea/icon";

<Icon name="clapper" />
<Icon path="M4 12h16M12 4v16" />
```

`icons.ts` has every name. `path` is for one of your own, drawn in a 24 by 24 square with lines and no fill.

## Get it right

- It says nothing to a screen reader. What it is in needs words, or a `label`.
- It's as large as `width` and `height` say in your CSS: 16 by 16 unless you say. It takes the colour of the words around it.

## Check it

It stands level with the words beside it, light and dark.
