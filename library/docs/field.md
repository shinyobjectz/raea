---
title: Field
says: Something to fill in, with its name over it.
icon: M4 9h16v9H4zM4 5h7M8 12v3
---
## Use it

```tsx
import { Field, Input } from "@/components/raea/field";

<Field label="Name of the campaign" required error={wrong}>
  <Input value={name} onChange={setName} required />
</Field>
<Field label="What should change">
  <Input rows={4} value={brief} onChange={setBrief} />
</Field>
```

A `<select>` or an `<input type="date">` of your own in a `Field` looks the same. `onChange` comes once the input is left, not with each letter: for that, use `onInput`.

## Get it right

- The name over it always stays. A `placeholder` is an example, never the name.
- Say in `error` what to do about it: "Pick a date after today". It's read aloud as soon as it is there, and the input is marked as wrong.

## Check it

Press the words over it: the keyboard goes to the input.
