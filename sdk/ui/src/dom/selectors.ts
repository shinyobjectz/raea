// Selectors on the page's DOM: the tree @raea/ui/selectors matches over, :focus-visible and the rest of the
// pseudo-classes an element's state answers, querySelector.
import { matches, parseSelector, type Complex, type Tree } from "../selectors";
import { Control_, Element_, FOCUSABLE_TAGS, HTMLOptionElement_, Node_, S, disabledEl, doc, html, isField, misses } from "./all";

export { parseSelector };

const tree: Tree<Element_> = {
  tag: (el) => el.localName,
  // the page's attribute names have no case
  attr: (el, name) => el.getAttribute(name.toLowerCase()),
  parent: (el) => (el.parentNode instanceof Element_ ? el.parentNode : null),
  siblings: (el) => (el.parentNode ? el.parentNode._kids.filter((k): k is Element_ => k instanceof Element_) : [el]),
  within: (el, sel) => query(el, "", true, sel, el).length > 0,
  pseudo(el, name) {
    switch (name) {
      case "root":
        if (el !== html) return false;
        break;
      case "empty":
        if (el._kids.length || el._inline) return false;
        break;
      case "disabled":
        if (!disabledEl(el)) return false;
        break;
      case "enabled":
        if (!FOCUSABLE_TAGS.has(el.localName) || disabledEl(el)) return false;
        break;
      case "checked":
        if (!((el as Control_).checked === true || (el as HTMLOptionElement_).selected === true)) return false;
        break;
      case "focus":
        if (S.active !== el) return false;
        break;
      case "focus-visible":
        if (S.active !== el || !S.focusVisible) return false;
        break;
      case "focus-within":
        if (!S.active || !el.contains(S.active)) return false;
        break;
      case "hover":
      case "active":
      case "target":
      case "visited":
      case "autofill":
      case "fullscreen":
      case "modal":
      case "popover-open":
        return false;
      case "link":
      case "any-link":
        if (!(el.localName === "a" && el.hasAttribute("href"))) return false;
        break;
      case "read-only":
        if (isField(el) && !el.hasAttribute("readonly")) return false;
        break;
      case "read-write":
        if (!isField(el) || el.hasAttribute("readonly")) return false;
        break;
      case "required":
        if (!el.hasAttribute("required")) return false;
        break;
      case "optional":
        if (el.hasAttribute("required")) return false;
        break;
      case "placeholder-shown":
        if (!(isField(el) && el.hasAttribute("placeholder") && !(el as Control_).value)) return false;
        break;
      default:
        misses.set(`selector.:${name}`, (misses.get(`selector.:${name}`) ?? 0) + 1);
        return false;
    }
    return true;
  },
};

export function matchesSelector(el: Element_, sel: Complex[], scope: Node_): boolean {
  // a document's :scope is its root element
  return matches(tree, el, sel, scope === doc ? html : scope);
}

export function query(root: Node_, s: string, first: boolean, parsed?: Complex[], scope?: Node_): Element_[] {
  const sel = parsed ?? parseSelector(s);
  const out: Element_[] = [];
  const sc = scope ?? root;
  const walk = (n: Node_): boolean => {
    for (const k of n._kids) {
      if (k instanceof Element_) {
        if (matchesSelector(k, sel, sc)) {
          out.push(k);
          if (first) return true;
        }
        if (walk(k)) return true;
      } else if (k._kids.length && walk(k)) return true;
    }
    return false;
  };
  walk(root);
  return out;
}
