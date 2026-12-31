---
title: Matrix
says: Every version of a campaign in one grid, laid out by what makes each one different.
icon: M4 4h16v16H4zM4 9.5h16M9.5 4v16M14.75 9.5V20M9.5 14.75H20
---
## Use it

```tsx
import { Matrix } from "@/components/raea/matrix";

<Matrix
  items={[
    { id: "1", factors: { opening: "Price", size: "1080x1920" }, still: "/1.jpg" },
    { id: "2", factors: { opening: "Taste", size: "1080x1920" }, standing: "approved", still: "/2.jpg" },
  ]}
  value={group}
  onChange={setGroup}
  current={id}
  onOpen={setId}
/>
```

`factors` is whatever tells one version from the others, as plain words. `value` is the group somebody chose: `{ opening: "Price" }`, or `{}` for everything. A comment or an approval for a group is for every item with those values, and `within(item.factors, group)` from `./arrange` says which those are.

`MatrixFrame` has the headings alone, for squares of your own: give it what `arrange` returns as `arranged`.

## Get it right

- Factors come from the data. Don't write a list of them into the page, and don't make rows and columns yourself.
- A factor that every item shares isn't shown, because it tells nothing apart.
- Keep `value`, `view` and `current` in the page's own state. Show the open version beside the matrix, or below it on a phone.
- Work `standing` out from what happened (made, commented on, approved) if you can, and don't store it twice.

## Check it

Pick a heading: every version under it is marked. Pick it again: none is. Tab reaches every heading and version.
