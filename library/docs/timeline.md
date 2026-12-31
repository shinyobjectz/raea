---
title: Timeline
says: What happened, by day.
icon: M6 4v16M6 7h.01M10 7h10M10 12h7M10 17h9M4.5 12h3M4.5 17h3
---
## Use it

```tsx react
import { Face } from "@/components/raea/face";
import { Thumb } from "@/components/raea/thumb";
import { Timeline, TimelineEntry, TimelineLine } from "@/components/raea/timeline";

<Timeline label="Activity" items={sittings}>
  {(x) => (
    <TimelineEntry title={x.project} lead={<Thumb src={x.still} />} onOpen={() => open(x.id)}>
      <TimelineLine lead={<Face photo={x.photo} />} note="10:24">{x.what}</TimelineLine>
    </TimelineEntry>
  )}
</Timeline>
```

```tsx solid
import { Face } from "@/components/raea/face";
import { Thumb } from "@/components/raea/thumb";
import { Timeline, TimelineEntry, TimelineLine } from "@/components/raea/timeline";

<Timeline label="Activity" items={sittings}>
  {(x) => (
    <TimelineEntry title={x().project} lead={<Thumb src={x().still} />} onOpen={() => open(x().id)}>
      <TimelineLine lead={<Face photo={x().photo} />} note="10:24">{x().what}</TimelineLine>
    </TimelineEntry>
  )}
</Timeline>
```

`day` is the heading in words, as "Today", over everything that has it. It's worked out where the person is and not on the server. Put a `Comment` in an entry for what somebody said.

## Get it right

- One entry for one sitting: ten approvals in five minutes are one line, "approved 10 versions".
- Write each line so that it reads after a face: "approved 10 versions".

## Check it

With more than `most`, a button shows the earlier ones. With none, it says what will be here.
