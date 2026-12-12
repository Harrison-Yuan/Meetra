import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { zh, type Copy } from "./zh";
import { en } from "./en";
import { ja } from "./ja";
import { ko } from "./ko";
import { ru } from "./ru";

export type Lang = "zh" | "en" | "ja" | "ko" | "ru";

export const copy: Record<Lang, Copy> = { zh, en, ja, ko, ru };

export const UI_LANGUAGE_OPTIONS: Array<{ code: "auto" | Lang; label: string }> = [
  { code: "auto", label: "" },
  { code: "zh", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "ru", label: "Русский" },
];

export const LOCALES: Record<Lang, string> = {
  zh: "zh-CN",
  en: "en-US",
  ja: "ja-JP",
  ko: "ko-KR",
  ru: "ru-RU",
};

const LANGS: Lang[] = ["zh", "en", "ja", "ko", "ru"];

export function isLang(value: string): value is Lang {
  return (LANGS as string[]).includes(value);
}

/**
 * 设置里的 uiLanguage 是用户选择（auto 或具体语言）；auto 时按系统首选语言落到
 * 我们支持的五种界面语言，中文变体统一用简体界面。
 */
export function resolveLang(uiLanguage: string, system: string): Lang {
  const choice = uiLanguage.trim().toLowerCase();
  if (choice && choice !== "auto") {
    if (isLang(choice)) return choice;
    // 旧设置里可能是 zh-CN / en-US 这类完整语言码。
    if (choice.startsWith("zh") || choice.startsWith("yue")) return "zh";
    if (choice.startsWith("ja")) return "ja";
    if (choice.startsWith("ko")) return "ko";
    if (choice.startsWith("ru")) return "ru";
    if (choice.startsWith("en")) return "en";
  }
  const value = system.trim().toLowerCase();
  if (value.startsWith("zh") || value.startsWith("yue")) return "zh";
  if (value.startsWith("ja")) return "ja";
  if (value.startsWith("ko")) return "ko";
  if (value.startsWith("ru")) return "ru";
  return "en";
}

/** 用 `{name}` 占位符填参数；缺参数时保留原样，漏翻的地方一眼能看出来。 */
export function fill(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in vars ? String(vars[key]) : whole,
  );
}

const STORAGE_KEY = "meetra-ui-lang";

function initialLang(): Lang {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && isLang(saved)) return saved;
  } catch {
    // 隐私模式等读不到 localStorage 时按系统语言走。
  }
  return resolveLang("auto", navigator.language);
}

interface I18nValue {
  lang: Lang;
  t: Copy;
  setLang: (lang: Lang) => void;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // 存不住也不影响本次切换。
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = LOCALES[lang];
    document.title = lang === "zh" ? "会译 Meetra" : "Meetra";
  }, [lang]);

  // 主窗口切换语言时，已经打开的悬浮字幕窗也要跟着换。
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && event.newValue && isLang(event.newValue)) {
        setLangState(event.newValue);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo(() => ({ lang, t: copy[lang], setLang }), [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}
