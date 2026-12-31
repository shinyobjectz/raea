---
title: Toast
says: A few words on what was just done, with the way back.
icon: M4 13h16v6H4zM7 16h6M17 16h.01M8 5h8
---
## Use it

```tsx
import { Toast, toast } from "@/components/raea/toast";

// once, at the end of the page
<Toast />

// from anywhere
toast("Deleted “Summer cut”", { undo: restore });
toast("That didn’t save. Try again.", { tone: "bad" });
```

## Get it right

- Only for what somebody just did and can't see on the page.
- Say what's so now: "Link copied". Where something can be taken back, always give `undo`.

## Check it

It goes after three seconds, or eight with something to press or to read. A screen reader says it.
