---
title: Comment
says: What somebody said, with their face and the moment they mean.
icon: M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12h5
---
## Use it

```tsx
import { Answer, Comment, Comments } from "@/components/raea/comment";

<Comments>
  <li>
    <Comment
      who={{ name: "Maya", photo: "/maya.jpg" }}
      text="Keep her sunglasses in the crop."
      tags={<span>0:04</span>}
      still="/frame.jpg"
      onOpen={show}
    />
    <Answer who={{ name: "Jon" }} still="/after.jpg">
      moved the crop up.
    </Answer>
  </li>
</Comments>
```

Without an `onOpen` the words are plain words. Buttons for what can be done with it are its children, shown while it's pointed at.

## Get it right

- Only what a person said gets a bubble. What was done about it is an `Answer`, so people can tell the two apart.
- Somebody's reply goes in the same `<li>`, in an element with the class `raea-under`.

## Check it

Two comments under each other line up on the left, and a long one wraps inside its bubble.
