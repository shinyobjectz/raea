---
title: Search
says: A search over what's on the page.
icon: M20 20l-4.5-4.5M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0
---
## Use it

```tsx
import { Search } from "@/components/raea/search";

<Search label="Search the projects" value={text} onChange={setText} folds />
```

With `folds` it's only an icon until it's pressed, and again once it's left empty.

## Get it right

- `onChange` comes with each letter. Sift what's on the page right then. If you ask a server, wait until the typing stops.
- Say it when nothing is found, with an `Empty`, and keep the search in sight.

## Check it

With `folds`: press the icon, type, press Escape. It's empty and closed, and everything is back.
