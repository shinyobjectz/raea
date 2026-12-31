// What a tooltip shows and where it stands. It listens to the whole page.
const made = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  is: Partial<HTMLElementTagNameMap[K]>,
) => Object.assign(document.createElement(tag), is);
/** Shows them in `tip`, a popover, until what comes back is called. */
export function tips(tip: () => HTMLElement) {
  const show = (e: Event) => {
      const of = (e.target as Element).closest?.("[data-tip]");
      if (!of || e.type === "pointerdown")
        return tip().matches(":popover-open") && tip().hidePopover();
      const r = of.getBoundingClientRect(),
        beside = !!of.closest('[data-tip-side="right"]'),
        pic = of.getAttribute("data-pic");
      tip().replaceChildren(
        ...(pic ? [made("img", { src: pic, alt: "" })] : []),
        made("b", { textContent: of.getAttribute("data-tip")! }),
        // what it is, each factor's name beside its value in that factor's colour
        ...(JSON.parse(of.getAttribute("data-tags") ?? "[]") as [unknown, string, string][]).map(
          ([tone, name, value]) => {
            const row = made("span", {}),
              tag = made("span", { className: "raea-tag", textContent: value });
            tag.dataset.tone = `${tone ?? ""}`;
            row.append(made("small", { textContent: name }), tag);
            return row;
          },
        ),
      );
      tip().toggleAttribute("data-pic", !!pic);
      tip().showPopover();
      const w = tip().offsetWidth,
        h = tip().offsetHeight,
        below = r.bottom + 8 + h < innerHeight ? r.bottom + 8 : r.top - 8 - h;
      tip().style.left = `${beside ? r.right + 8 : Math.max(8, Math.min(innerWidth - w - 8, r.left + (r.width - w) / 2))}px`;
      tip().style.top = `${beside ? r.top + (r.height - h) / 2 : below}px`;
    },
    over = (e: PointerEvent) => e.pointerType === "mouse" && show(e);
  addEventListener("pointerover", over);
  addEventListener("pointerdown", show, true);
  return () => {
    removeEventListener("pointerover", over);
    removeEventListener("pointerdown", show, true);
  };
}
