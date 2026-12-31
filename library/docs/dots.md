---
title: Dots
says: Where each of many stands against what's usual.
icon: M4 19h16M7 14h.01M10 15h.01M12.5 11h.01M15 14h.01M18 6h.01M12 4v2.5
---
## Use it

```tsx
import { Dots } from "@/components/raea/dots";

<Dots
  rows={[
    {
      id: "tiktok",
      title: "TikTok",
      note: "24 posts",
      items: [
        { id: "1", value: 0.6, label: "Unboxing" },
        { id: "2", value: 12, label: "First sip", still: "/sip.jpg", named: true, tone: "good" },
      ],
    },
  ]}
  onOpen={(id) => open(id)}
/>
```

`value` is how many times the usual it is: 1 is the usual, 2 twice that. The line goes by times, so twice as many is as far from the middle as half.

## Get it right

- Work the usual out of each row by itself, with the median: one big hit moves an average.
- `named` is for the two or three that are talked about.

## Check it

Two `named` ones close together stand at different heights, and each dot says its value aloud. On a phone, name fewer.
