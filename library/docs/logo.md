---
title: Logo
says: A brand’s mark on its own ground, so any logo sits well beside any other.
icon: M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8
---
## Use it

```tsx
import { Logo } from "@/components/raea/logo";

<Logo src={brand.logo} name={brand.name} size={40} />
```

It looks at the picture and works out how to frame it: a full tile fills the square, and a bare mark gets room around it. Until there's a picture, the first letter of `name` stands in.

## Get it right

- Serve the logo from your own address, or with CORS headers. One that can't be read is shown whole.
- The brand’s name goes beside it in words. The logo says nothing to a screen reader.

## Check it

Put a white logo, a dark one and one that is only a word in a row: they look like a set.
