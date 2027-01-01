// Reversible Simplified Chinese / English localization for raea.
// Persists one browser preference (raea.lang: system | zh | en) plus ?lang=system|zh|en, auto-detects
// from browser and OS/system locale by default, and loads the zh-CN dictionary on demand so English
// visitors never download it.
import type { Pattern } from "./lang-zh.ts";

export type Lang = "en" | "zh";
export type LangPref = "system" | Lang;
export type LangPack = {
  exact: Record<string, string>;
  patterns: readonly Pattern[];
};
export type DetectEnv = {
  languages?: readonly string[];
  language?: string;
  systemLocale?: string | null;
};

const KEY = "raea.lang";
const ATTRS = ["placeholder", "title", "aria-label", "data-tip"] as const;
const SKIP =
  'script, style, code, pre, kbd, textarea, [contenteditable="true"], [contenteditable=""], [data-no-i18n]';

export const LOCALES: readonly { id: LangPref; label: string }[] = [
  { id: "system", label: "System" },
  { id: "zh", label: "简体中文" },
  { id: "en", label: "English" },
];

const validLocale = (v: unknown): v is Lang => v === "zh" || v === "en";
const validPref = (v: unknown): v is LangPref => v === "system" || validLocale(v);
const isZhTag = (tag: unknown) => typeof tag === "string" && /^zh(?:[-_]|$)/i.test(tag.trim());

let currentPref: LangPref | null = null;
let queryChecked = false;
let zhPack: LangPack | null = null;
let zhLoading: Promise<boolean> | null = null;
const listeners = new Set<(resolved: Lang, pref: LangPref) => void>();

function storageRead(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(KEY);
  } catch (err) {
    console.warn("raea: lang storage read failed", err);
    return null;
  }
}

function storageWrite(v: LangPref): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    if (v === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, v);
    return true;
  } catch (err) {
    console.warn("raea: lang storage write failed", err);
    return false;
  }
}

/** Auto-detect locale from browser languages first, then OS/system locale via Intl. */
export function detectLang(env?: DetectEnv): Lang {
  const nav =
    env && ("languages" in env || "language" in env)
      ? env
      : typeof navigator !== "undefined"
        ? navigator
        : null;
  const browserTags = [
    ...(Array.isArray(nav?.languages) ? nav.languages : []),
    nav?.language,
  ].filter((t): t is string => typeof t === "string" && !!t.trim());
  if (browserTags.length && isZhTag(browserTags[0])) return "zh";
  let systemTag = env && "systemLocale" in env ? env.systemLocale : null;
  if (systemTag == null && typeof Intl !== "undefined") {
    try {
      systemTag = Intl.DateTimeFormat().resolvedOptions().locale;
    } catch (err) {
      console.warn("raea: system locale lookup failed", err);
      systemTag = null;
    }
  }
  if (isZhTag(systemTag)) return "zh";
  if (browserTags.some(isZhTag)) return "zh";
  return "en";
}

function readQuery(): LangPref | null {
  if (queryChecked || typeof location === "undefined") return null;
  queryChecked = true;
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (validPref(q)) {
      currentPref = q;
      storageWrite(q);
      return q;
    }
  } catch (err) {
    console.warn("raea: lang query parse failed", err);
    return null;
  }
  return null;
}

/** Stored preference: "system" (follow browser/OS), "zh", or "en". */
export function langPref(): LangPref {
  const q = readQuery();
  if (q) return q;
  const saved = storageRead();
  if (validLocale(saved)) return saved;
  if (validPref(currentPref)) return currentPref;
  return "system";
}

/** Active resolved locale: "zh" or "en". */
export function lang(): Lang {
  const pref = langPref();
  return pref === "system" ? detectLang() : pref;
}

/** Register a translation pack directly (used by tests or preloaded callers). */
export function setLangPack(pack: LangPack) {
  zhPack = pack;
}

/** Lazily fetch lang-zh.js from the same path as app.js when Simplified Chinese is active. */
export function ensureZh(): Promise<boolean> {
  if (zhPack) return Promise.resolve(true);
  if (zhLoading) return zhLoading;
  if (typeof location === "undefined") return Promise.resolve(false);
  let url: string;
  try {
    const base = new URL(import.meta.url);
    url = new URL(`lang-zh.js${base.search}`, base).href;
  } catch (err) {
    console.warn("raea: lang pack URL failed", err);
    return Promise.resolve(false);
  }
  zhLoading = import(url)
    .then((mod: { ZH_EXACT?: Record<string, string>; ZH_PATTERNS?: readonly Pattern[] }) => {
      if (mod?.ZH_EXACT && mod?.ZH_PATTERNS) {
        zhPack = { exact: mod.ZH_EXACT, patterns: mod.ZH_PATTERNS };
        if (lang() === "zh") applyAll("zh");
        return true;
      }
      return false;
    })
    .catch((err) => {
      console.warn("raea: lang pack load failed", err);
      zhLoading = null;
      return false;
    });
  return zhLoading;
}

export function translate(text: string, to: Lang = lang()): string {
  if (to !== "zh" || typeof text !== "string" || !text || !zhPack) return text;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!m || !m[2]) return text;
  const [, lead, core, trail] = m;
  const norm = core.includes("’") ? core.replaceAll("’", "'") : core;
  const exact = zhPack.exact[core] ?? (norm !== core ? zhPack.exact[norm] : undefined);
  if (exact !== undefined) return lead + exact + trail;
  for (const [re, rep] of zhPack.patterns) {
    if (re.test(norm)) {
      const out = typeof rep === "function" ? norm.replace(re, rep) : norm.replace(re, rep);
      if (out !== norm) return lead + out + trail;
    }
  }
  return text;
}

export function onLang(fn: (resolved: Lang, pref: LangPref) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const originText = new WeakMap<Node, string>();
const lastText = new WeakMap<Node, string>();
const originAttr = new WeakMap<Element, Map<string, string>>();
const lastAttr = new WeakMap<Element, Map<string, string>>();
const roots = new Map<Node, MutationObserver>();
let applying = false;
let systemHooked = false;

const skipElement = (el: Element | null) =>
  !el || typeof el.closest !== "function" || !!el.closest(SKIP);
const skipText = (node: Node) => !node.parentElement || skipElement(node.parentElement);

function applyText(node: Node, to: Lang) {
  if (skipText(node)) return;
  const cur = node.nodeValue ?? "";
  if (!originText.has(node) || (lastText.has(node) && cur !== lastText.get(node))) {
    originText.set(node, cur);
  }
  const src = originText.get(node) ?? "";
  const next = to === "zh" ? translate(src, "zh") : src;
  lastText.set(node, next);
  if (cur !== next) node.nodeValue = next;
}

function applyAttr(el: Element, attr: string, to: Lang) {
  if (skipElement(el)) return;
  if (!el.hasAttribute(attr)) {
    originAttr.get(el)?.delete(attr);
    lastAttr.get(el)?.delete(attr);
    return;
  }
  const cur = el.getAttribute(attr) ?? "";
  let orig = originAttr.get(el);
  if (!orig) {
    orig = new Map();
    originAttr.set(el, orig);
  }
  let last = lastAttr.get(el);
  if (!last) {
    last = new Map();
    lastAttr.set(el, last);
  }
  if (!orig.has(attr) || (last.has(attr) && cur !== last.get(attr))) orig.set(attr, cur);
  const src = orig.get(attr) ?? "";
  const next = to === "zh" ? translate(src, "zh") : src;
  last.set(attr, next);
  if (cur !== next) el.setAttribute(attr, next);
}

function walkSubtree(node: Node | null, to: Lang) {
  if (!node) return;
  if (node.nodeType === 3) {
    applyText(node, to);
    return;
  }
  if (node.nodeType !== 1 && node.nodeType !== 11) return;
  if (node.nodeType === 1) {
    const el = node as Element;
    if (skipElement(el)) return;
    for (const attr of ATTRS) if (el.hasAttribute(attr)) applyAttr(el, attr, to);
  }
  for (let child = node.firstChild; child; child = child.nextSibling) walkSubtree(child, to);
}

function syncHtmlLang(v: Lang) {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = v === "zh" ? "zh-CN" : "en";
  }
}

function runApplying(fn: () => void) {
  applying = true;
  try {
    fn();
  } finally {
    for (const obs of roots.values()) obs.takeRecords();
    applying = false;
  }
}

function applyAll(to: Lang = lang()) {
  syncHtmlLang(to);
  if (!roots.size) return;
  runApplying(() => {
    for (const [root, obs] of [...roots.entries()]) {
      if (!root.isConnected) {
        obs.disconnect();
        roots.delete(root);
        continue;
      }
      walkSubtree(root, to);
    }
  });
}

function notify(resolved: Lang, pref: LangPref) {
  for (const fn of [...listeners]) {
    try {
      fn(resolved, pref);
    } catch (err) {
      console.warn("raea: lang listener failed", err);
    }
  }
}

export function setLang(v: LangPref): Lang {
  if (!validPref(v)) return lang();
  const prevPref = langPref();
  const prevResolved = lang();
  queryChecked = true;
  currentPref = v;
  storageWrite(v);
  const nextResolved = lang();
  syncHtmlLang(nextResolved);
  if (nextResolved === "zh") void ensureZh();
  if (prevResolved !== nextResolved) applyAll(nextResolved);
  if (prevPref !== v || prevResolved !== nextResolved) notify(nextResolved, v);
  return nextResolved;
}

export function installLang(
  root: Node | null = typeof document !== "undefined" ? document.body : null,
) {
  const active = lang();
  syncHtmlLang(active);
  if (active === "zh") void ensureZh();
  if (!systemHooked && typeof addEventListener === "function") {
    systemHooked = true;
    addEventListener("languagechange", () => {
      if (langPref() !== "system") return;
      const next = lang();
      if (next === "zh") void ensureZh();
      applyAll(next);
      notify(next, "system");
    });
  }
  if (!root || typeof MutationObserver === "undefined") return;
  if (roots.has(root)) {
    runApplying(() => walkSubtree(root, active));
    return;
  }
  const dirtyNodes = new Set<Node>();
  const dirtyAttrs = new Map<Element, Set<string>>();
  let queued = false;

  const flush = () => {
    queued = false;
    const to = lang();
    runApplying(() => {
      for (const [el, names] of dirtyAttrs) {
        if (!el.isConnected) continue;
        for (const attr of names) applyAttr(el, attr, to);
      }
      dirtyAttrs.clear();
      for (const n of dirtyNodes) if (n.isConnected) walkSubtree(n, to);
      dirtyNodes.clear();
    });
  };

  const obs = new MutationObserver((records) => {
    if (applying) return;
    for (const r of records) {
      if (r.type === "characterData") dirtyNodes.add(r.target);
      else if (r.type === "attributes" && r.attributeName && r.target.nodeType === 1) {
        const el = r.target as Element;
        let names = dirtyAttrs.get(el);
        if (!names) {
          names = new Set();
          dirtyAttrs.set(el, names);
        }
        names.add(r.attributeName);
      } else if (r.type === "childList") {
        for (const n of r.addedNodes) dirtyNodes.add(n);
      }
    }
    if (!queued && (dirtyNodes.size || dirtyAttrs.size)) {
      queued = true;
      queueMicrotask(flush);
    }
  });

  roots.set(root, obs);
  obs.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...ATTRS],
  });
  runApplying(() => walkSubtree(root, active));
}
