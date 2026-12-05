import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import en, { type Dictionary } from "./en";
import hinglish from "./hinglish";
import { SECTIONS, type Strings } from "./sections";

export type Locale = "en" | "hinglish";

function merge(base: Strings, extra: Strings): Strings {
  const out: Strings = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    const cur = out[k];
    out[k] = typeof v === "object" && typeof cur === "object" ? merge(cur, v) : v;
  }
  return out;
}
const build = (base: Dictionary, lang: "en" | "hinglish") =>
  SECTIONS.reduce<Strings>((acc, s) => merge(acc, s[lang]), base as unknown as Strings) as unknown as Dictionary;
const DICTS: Record<Locale, Dictionary> = { en: build(en, "en"), hinglish: build(hinglish, "hinglish") };
const STORAGE_KEY = "unicycle.locale";

interface I18nValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  /** t("nav.home") or t("chat.placeholder", { channel: "general" }) */
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function lookup(dict: Dictionary, key: string): string | undefined {
  return key.split(".").reduce<any>((node, part) => (node ? node[part] : undefined), dict);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => (localStorage.getItem(STORAGE_KEY) as Locale) || "en");
  useEffect(() => { document.documentElement.lang = locale === "hinglish" ? "hi-Latn" : "en"; }, [locale]);
  const setLocale = useCallback((l: Locale) => { localStorage.setItem(STORAGE_KEY, l); setLocaleState(l); }, []);
  const t = useCallback((key: string, vars?: Record<string, string | number>) => {
    let s = lookup(DICTS[locale], key) ?? lookup(DICTS.en, key) ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    return s;
  }, [locale]);
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
