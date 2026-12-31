---
title: Button
says: What somebody presses to do something, with words or only an icon.
icon: M4 8h16v8H4zM9 12h6
---
## Use it

```tsx
import { Button, Dot, IconButton } from "@/components/raea/button";

<Button kind="main" icon="send" busy={sending} onClick={send}>Send for review</Button>
<Button href="/cut.mp4" download="cut.mp4" icon="download">Download</Button>
<IconButton icon="comments" label="Comments" value={open} onClick={flip}>
  <Dot count={3} />
</IconButton>
```

## Get it right

- One `main` to a page: what somebody came to do. If two things look like the most important one, neither does.
- Say what happens: "Send for review", not "Submit". An icon alone needs a `label` that says the same.
- Set `busy` from the press until the answer is here, so nobody presses twice.

## Check it

Tab reaches it, and Enter and Space press it. One with an `href` opens in a new tab with the middle button, as a link does.
