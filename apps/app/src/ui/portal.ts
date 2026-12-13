// Where the app's floating menus mount. In the app that's the page's body (radix's own default); a host that draws the
// app inside a shadow root (the raea.io hero, apps/site/real) points it at its mount, so the menus get the app's styles.
let root: HTMLElement | undefined
export const portalRoot = () => root
export const setPortalRoot = (el: HTMLElement | null | undefined) => void (root = el ?? undefined)
