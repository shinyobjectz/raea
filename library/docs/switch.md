---
title: Switch
says: Something that is either so or not, and is changed at once.
icon: M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7M16 12h.01
---
## Use it

```tsx
import { Row } from "@/components/raea/row";
import { Switch } from "@/components/raea/switch";

<Row title="Tell me by email" note="When somebody comments" control>
  <Switch value={mail} onChange={setMail} />
</Row>
```

By itself it needs a `label`. In a `Row` with `control`, a press anywhere on the line switches it, and the title is what it is called.

## Get it right

- It acts at once. In a form that has to be sent, a checkbox is what people expect.
- Name what's on, not what the switch does: "Tell me by email".

## Check it

Space switches it, and a screen reader says "switch, on".
