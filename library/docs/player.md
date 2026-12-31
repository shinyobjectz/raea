---
title: Player
says: A video with every comment on its timeline, and a pen to mark up the moment somebody means.
icon: M3 5h18v11H3zM10 8.2v4.6l4-2.3zM3 20h18M8 18.5v3
---
## Use it

```tsx
import { Player } from "@/components/raea/player";
import { Markup } from "@/components/raea/markup";

<Player
  src="/cut.mp4"
  poster="/cut.jpg"
  value={now}
  onChange={setNow}
  marks={notes}
  onMark={show}
  part={part}
  onPart={setPart}
>
  {(ratio) => part && <Markup ratio={ratio} placeholder="Say what should change" onSend={save} />}
</Player>
```

`value` is where the video is: set it, and the video goes there. `controller` gives you a handle to play and pause it from outside. It fills the height of what it's in. Where that has none, it's as tall as the video is at that width.

`Markup` calls `onSend(text, ink)`. `ink` is lines from point to point, each point `[x, y]` from the top left, 0 to 1. `<Marks ink={ink} />` shows them again.

## Get it right

- The server must answer range requests, or it can't jump to a moment.
- Who said it comes from your sign-in, on the server. Never take it from the page.
- Save the version of the video with each comment. A comment on version 2 isn't about version 3.
- Give an agent the seconds and the place with the words: "0:04, near the top right: keep the sunglasses in".

- While the pen is out, the arrow keys move the stretch it's about, from any button under the video, and with Shift only its end. Drawing needs a pointer, but a comment can be sent without one.

## Check it

Press the pen: it pauses, and dragging draws on the picture. Write something and send it: a face is on the timeline there, and pressing it calls `onMark`.
