// raea cloud's locale switcher (../../lang.js), loaded beside this bundle
export type Locale = "zh" | "en"
export type LocalePref = "system" | Locale
export const LOCALES: readonly (readonly [LocalePref, string])[]
export function detectLang(env?: { languages?: readonly string[]; language?: string; systemLocale?: string }): Locale
export function langPref(): LocalePref
export function lang(): Locale
export function setLang(v: LocalePref): Locale
export function translate(text: string, to?: Locale): string
export function onLang(fn: (resolved: Locale, pref: LocalePref) => void): () => void
export function installLang(root?: ParentNode | null): void
