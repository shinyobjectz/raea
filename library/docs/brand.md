---
title: Make it yours
says: A brand is a handful of variables, set once in your own styles, for light and for dark.
icon: M12 21a9 9 0 1 1 9-9c0 2.5-2 3.5-4 3.5h-2a2 2 0 0 0-1.5 3.3A1.4 1.4 0 0 1 12 21M7.5 11h.01M10.5 7.5h.01M15 8h.01
---
## Use it

```css
:root {
  color-scheme: light dark;
  --main: light-dark(#0b6b4f, #54d6a8);
  --on-main: light-dark(#fff, #06251b);
  --face: "Your typeface", system-ui, sans-serif;
  --small: 4px;
  --mid: 8px;
  --large: 12px;
}
```

Put it anywhere in your own styles, before or after the components': theirs weigh nothing, so yours always win. Every name begins with `raea-`, so none of them is one your app has already. `light-dark()` gives the colour for light first and for dark second, and `color-scheme` decides which: `light`, `dark`, or `light dark` to go by the person's own setting. On one part of a page, `color-scheme: dark` there is enough. It's light unless you say, and dark inside a `.dark` class or a `data-theme="dark"`, which is how most apps with a theme say it.

## Get it right

- Begin with `--main`, `--face` and the three corners. Most brands need no more.
- Words on `--main` are `--on-main`. Look at the two together, light and dark: they need a contrast of at least 4.5 to 1.
- Leave `--bad`, `--soon`, `--you` and `--good` as they are unless they clash. People know what red, amber, blue and green mean here.
- Say `color-scheme` in a stylesheet your build reads, under a class or an attribute if people can switch, and not in a `style` set by a script. Some build tools rewrite `light-dark()` and only go by what they've read.
- Load your typeface yourself. Until it's there, the next one in `--face` is used. Set `--face` on `:root`, because the sizes of type are made from it there.
- For anything a variable doesn't reach, give a part a `class` of yours. For more than that, the files are yours to change.
- With a theme of shadcn's, give the components its colours once: `--main: var(--primary)`, `--on-main: var(--primary-foreground)`, `--ink: var(--foreground)`, `--page: var(--background)` and `--large: var(--radius)`. They change with it.
- Load your own global styles before the components'. A rule of yours for every `button` or `h2` then leaves the ones in a component as they are, and any class of yours still wins.

## Check it

Look at one page of your app in light and in dark. Tab through it: what's focused has an outline you can see on every background.
