---
title: Dialog
says: Something over the page, until it's closed or somebody presses beside it.
icon: M3 4h18v16H3zM7 9h10M13 16h4
---
## Use it

```tsx
import { Ask } from "@/components/raea/dialog";
import { Field, Input } from "@/components/raea/field";

{open && (
  <Ask
    title="New project"
    submit="Create"
    onSubmit={(given) => create(given.get("name"))}
    onClose={() => setOpen(false)}
  >
    <Field label="Name"><Input name="name" required /></Field>
  </Ask>
)}
```

It's open for as long as it is on the page, so put it there and take it away. `Dialog` is the plain one, with a `label` and whatever you put in it.

## Get it right

- `onSubmit` returns something true once it worked. Otherwise it stays open: say what went wrong in there.
- Don't ask whether somebody is sure. Do it, and offer the way back with `toast(…, { undo })`.

## Check it

Escape, the cross and a press beside it all close it, and call `onClose` once. The keyboard can't leave it while it's open.
