// Reversible Simplified Chinese / English localization for raea.
// Persists one browser preference (raea.lang: system | zh | en) plus ?lang=system|zh|en, auto-detects
// from browser and OS/system locale by default, and loads the zh-CN dictionary on demand so English
// visitors never download it.
import { createSignal } from "solid-js";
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
// Only UI copy explicitly marked in the source is translated. Stored text and DOM nodes
// (including user names, quoted comments and accessible labels) are never rewritten.
const [revision, refresh] = createSignal(0);
export function uiText(text: string) {
  revision();
  return translate(text);
}

export const LOCALES: readonly { id: LangPref; label: string }[] = [
  { id: "system", label: "System" },
  { id: "zh", label: "简体中文" },
  { id: "en", label: "English" },
];

const validLocale = (v: unknown): v is Lang => v === "zh" || v === "en";
const validPref = (v: unknown): v is LangPref => v === "system" || validLocale(v);
const isZhTag = (tag: unknown) =>
  typeof tag === "string" &&
  /^zh(?:[-_]|$)/i.test(tag.trim()) &&
  !/[-_](?:Hant|TW|HK|MO)(?:[-_]|$)/i.test(tag);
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
  if (browserTags.length) return isZhTag(browserTags[0]) ? "zh" : "en";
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
  if (currentPref) return currentPref;
  const saved = storageRead();
  return (currentPref = validPref(saved) ? saved : "system");
}

/** Active resolved locale: "zh" or "en". */
export function lang(): Lang {
  const pref = langPref();
  return pref === "system" ? detectLang() : pref;
}

/** Register a translation pack directly (used by tests or preloaded callers). */
export function setLangPack(pack: LangPack) {
  zhPack = pack;
  refresh((v) => v + 1);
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
        setLangPack({ exact: mod.ZH_EXACT, patterns: mod.ZH_PATTERNS });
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
  const key = Object.hasOwn(zhPack.exact, core) ? core : norm;
  const exact = Object.hasOwn(zhPack.exact, key) ? zhPack.exact[key] : undefined;
  if (exact !== undefined) return lead + exact + trail;
  for (const [re, rep] of zhPack.patterns) {
    if (re.test(core)) {
      const out = typeof rep === "function" ? core.replace(re, rep) : core.replace(re, rep);
      if (out !== core) return lead + out + trail;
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

let systemHooked = false;

function syncHtmlLang(v: Lang) {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = v === "zh" ? "zh-CN" : "en";
  }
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
  if (prevResolved !== nextResolved) refresh((v) => v + 1);
  if (prevPref !== v || prevResolved !== nextResolved) notify(nextResolved, v);
  return nextResolved;
}

export function installLang() {
  const active = lang();
  syncHtmlLang(active);
  if (active === "zh") void ensureZh();
  if (!systemHooked && typeof addEventListener === "function") {
    systemHooked = true;
    addEventListener("languagechange", () => {
      if (langPref() !== "system") return;
      const next = lang();
      if (next === "zh") void ensureZh();
      syncHtmlLang(next);
      refresh((v) => v + 1);
      notify(next, "system");
    });
  }
}
