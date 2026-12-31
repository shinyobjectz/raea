---
title: Dropzone
says: A place to drop files on, and a button that chooses them.
icon: M4 15v4h16v-4M12 4v10M8.5 10.5L12 14l3.5-3.5
---
## Use it

```tsx
import { Dropzone, FileButton } from "@/components/raea/dropzone";

<Dropzone onFiles={add}>
  <FileButton icon="plus" accept="image/*,video/*" multiple onFiles={add}>Add files</FileButton>
</Dropzone>
```

It has no look of its own until something is held over it: what's in it's yours.

## Get it right

- Always give people the button too. Not everybody can drag, and nobody can on a phone.
- `accept` only holds for the button. What's dropped can be anything, so look at each file in `onFiles`.

## Check it

Hold a file over it: there's a blue edge. Drop it, and `onFiles` gets it and the page stays.
