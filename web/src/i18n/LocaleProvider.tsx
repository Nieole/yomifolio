import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { setRequestLocale } from '../api/http';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type AppLocale, type MessageCatalog } from './core';
import { PREFERENCE_KEYS, readPreference as readBrowserPreference } from '../utils/browserPreferences';
import { useDevicePreferences } from '../session/devicePreferences';

const LOCALE_STORAGE_KEY = PREFERENCE_KEYS.locale;
const localeCatalogLoaders: Record<AppLocale, () => Promise<{ messages: MessageCatalog }>> = {
  'zh-CN': () => import('./locales/zh-CN'),
  'en-US': () => import('./locales/en-US'),
};
const localeCatalogCache: Partial<Record<AppLocale, MessageCatalog>> = {};

type TranslationParams = Record<string, string | number | boolean | null | undefined | unknown>;

interface I18nContextValue {
  locale: AppLocale;
  locales: readonly AppLocale[];
  setLocale: (locale: AppLocale | string) => void;
  t: (key: string, params?: TranslationParams, defaultValue?: string) => string;
  formatDateTime: (value: string | number | Date | null | undefined, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number | null | undefined, options?: Intl.NumberFormatOptions) => string;
  formatRelativeTime: (value: string | number | Date | null | undefined) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function cacheLocaleMessages(locale: AppLocale, catalog: MessageCatalog) {
  localeCatalogCache[locale] = catalog;
}

function getCachedLocaleMessages(locale: AppLocale) {
  return localeCatalogCache[locale];
}

function isSupportedLocale(locale: string): locale is AppLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(locale);
}

export function normalizeAppLocale(locale?: string | null): AppLocale {
  const trimmed = String(locale ?? '').trim();
  if (isSupportedLocale(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('zh')) {
    return 'zh-CN';
  }
  if (lower.startsWith('en')) {
    return 'en-US';
  }
  return DEFAULT_LOCALE as AppLocale;
}

export function getClientLocale(readPreference?: typeof readBrowserPreference): AppLocale {
  if (typeof window === 'undefined') {
    return DEFAULT_LOCALE as AppLocale;
  }
  // React 之外的格式化函数沿用当前页面的语言。
  if (!readPreference && typeof document !== 'undefined' && document.documentElement.lang) {
    return normalizeAppLocale(document.documentElement.lang);
  }
  const stored = (readPreference ?? readBrowserPreference)(LOCALE_STORAGE_KEY);
  if (stored) {
    return normalizeAppLocale(stored);
  }
  return normalizeAppLocale(window.navigator.language);
}

// 复数形态按 `one=…|other=…` 写进词条值：段名是 Intl.PluralRules 的分类名，段序无关，
// 分类由 `count` 参数在当前语言下算出——不是「等于 1 取单数」，换成有 few/many 的语言也成立。
const PLURAL_FORM_PREFIX = /^(zero|one|two|few|many|other)=/;
const pluralRulesByLocale = new Map<AppLocale, Intl.PluralRules>();

function pluralRulesFor(locale: AppLocale) {
  let rules = pluralRulesByLocale.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRulesByLocale.set(locale, rules);
  }
  return rules;
}

// 没有 `|`、或有任一段缺分类前缀的模板都原样返回：中文这类无复数变化的语言写单一形态即可，
// 含字面 `|` 的文案也不会被误拆。
function selectPluralForm(locale: AppLocale, template: string, params?: TranslationParams) {
  if (!template.includes('|')) {
    return template;
  }
  const forms: Array<{ category: string; text: string }> = [];
  for (const segment of template.split('|')) {
    const prefix = PLURAL_FORM_PREFIX.exec(segment);
    if (!prefix) {
      return template;
    }
    forms.push({ category: prefix[1], text: segment.slice(prefix[0].length) });
  }
  const count = Number(params?.count);
  const category = Number.isFinite(count) ? pluralRulesFor(locale).select(count) : 'other';
  const picked = forms.find((form) => form.category === category)
    ?? forms.find((form) => form.category === 'other')
    ?? forms[0];
  return picked.text;
}

// 占位符写成 `{{名字#one=…/other=…}}` 时渲染成「值 + 按这个变量单独选出的形态」：一条文案里可以有
// 多个各自变形的计数，而 `one=…|other=…` 整条模板只认 count 一个。段间用 `/` 分隔，避开模板的 `|`。
// 值可能是 formatNumber 之后的千分位串或 '?' 这类占位，取出其中的数字再判，取不出就按 other 走。
function selectInlineForm(locale: AppLocale, spec: string, value: string) {
  const forms = new Map<string, string>();
  for (const segment of spec.split('/')) {
    const prefix = PLURAL_FORM_PREFIX.exec(segment);
    if (!prefix) {
      return null;
    }
    forms.set(prefix[1], segment.slice(prefix[0].length));
  }
  const digits = value.replace(/[^\d.-]/g, '');
  const numeric = digits === '' ? Number.NaN : Number(digits);
  const category = Number.isFinite(numeric) ? pluralRulesFor(locale).select(numeric) : 'other';
  return forms.get(category) ?? forms.get('other') ?? null;
}

function fillTemplate(locale: AppLocale, template: string, params?: TranslationParams) {
  const form = selectPluralForm(locale, template, params);
  if (!params) {
    return form;
  }
  return form.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, token: string) => {
    const marker = token.indexOf('#');
    const name = (marker < 0 ? token : token.slice(0, marker)).trim();
    const value = params[name];
    if (value == null) {
      return '';
    }
    const text = String(value);
    if (marker < 0) {
      return text;
    }
    const word = selectInlineForm(locale, token.slice(marker + 1), text);
    return word == null ? text : `${text} ${word}`;
  });
}

const relativeTimeFormatByLocale = new Map<AppLocale, Intl.RelativeTimeFormat>();

function relativeTimeFormatFor(locale: AppLocale) {
  let format = relativeTimeFormatByLocale.get(locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    relativeTimeFormatByLocale.set(locale, format);
  }
  return format;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30.44 * DAY_MS;
const YEAR_MS = 365.25 * DAY_MS;
const NOW_THRESHOLD_MS = 45_000;
const RELATIVE_TIME_STEPS: ReadonlyArray<{ below: number; unit: Intl.RelativeTimeFormatUnit; size: number }> = [
  { below: 45 * MINUTE_MS, unit: 'minute', size: MINUTE_MS },
  { below: 22 * HOUR_MS, unit: 'hour', size: HOUR_MS },
  { below: 26 * DAY_MS, unit: 'day', size: DAY_MS },
  { below: 11 * MONTH_MS, unit: 'month', size: MONTH_MS },
];

// 单位只按时间差的绝对值选，取整也先对绝对值做再带回符号（Math.round(-1.5) 是 -1），过去与未来对称。
// 45 秒以内一律是「现在」：服务器时钟快几秒也不会显示成「几秒后」。
function formatRelativeDiff(locale: AppLocale, diffMs: number) {
  const format = relativeTimeFormatFor(locale);
  const distance = Math.abs(diffMs);
  if (distance < NOW_THRESHOLD_MS) {
    return format.format(0, 'second');
  }
  const step = RELATIVE_TIME_STEPS.find((candidate) => distance < candidate.below)
    ?? { unit: 'year' as const, size: YEAR_MS };
  const amount = Math.round(distance / step.size);
  return format.format(diffMs < 0 ? -amount : amount, step.unit);
}

function getTemplate(locale: AppLocale, key: string) {
  const currentMessages = getCachedLocaleMessages(locale);
  const fallbackMessages = getCachedLocaleMessages(DEFAULT_LOCALE as AppLocale);
  return currentMessages?.[key] ?? fallbackMessages?.[key] ?? key;
}

export async function loadLocaleMessages(locale: AppLocale) {
  const cached = getCachedLocaleMessages(locale);
  if (cached) {
    return cached;
  }
  const module = await localeCatalogLoaders[locale]();
  cacheLocaleMessages(locale, module.messages);
  return module.messages;
}

interface LocaleProviderProps {
  children: ReactNode;
  initialLocale?: AppLocale;
  initialMessages?: MessageCatalog;
  fallbackMessages?: MessageCatalog;
}

export function LocaleProvider({
  children,
  initialLocale,
  initialMessages,
  fallbackMessages,
}: LocaleProviderProps) {
  const { readPreference, writePreference } = useDevicePreferences();
  const [resolvedInitialLocale] = useState(() => initialLocale ?? getClientLocale(readPreference));
  const initialCurrentMessages = initialMessages ?? getCachedLocaleMessages(resolvedInitialLocale) ?? {};
  const initialFallbackMessages = fallbackMessages
    ?? getCachedLocaleMessages(DEFAULT_LOCALE as AppLocale)
    ?? (resolvedInitialLocale === DEFAULT_LOCALE ? initialCurrentMessages : {});

  const [locale, setLocaleState] = useState<AppLocale>(resolvedInitialLocale);
  const [currentMessages, setCurrentMessages] = useState<MessageCatalog>(initialCurrentMessages);
  const [defaultMessages, setDefaultMessages] = useState<MessageCatalog>(initialFallbackMessages);

  useEffect(() => {
    if (Object.keys(currentMessages).length > 0) {
      cacheLocaleMessages(locale, currentMessages);
    }
  }, [locale, currentMessages]);

  useEffect(() => {
    if (Object.keys(defaultMessages).length > 0) {
      cacheLocaleMessages(DEFAULT_LOCALE as AppLocale, defaultMessages);
    }
  }, [defaultMessages]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      writePreference(LOCALE_STORAGE_KEY, locale);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale, writePreference]);

  // 请求语言必须在 layout effect 里同步：passive effect 先子后父，子组件挂载或随语言重新取数的请求
  // 会抢在这里之前发出，带上旧语言或干脆不带。请求经 localeHeaders() 取它。
  useLayoutEffect(() => {
    setRequestLocale(locale);
  }, [locale]);

  useEffect(() => {
    let active = true;
    if (Object.keys(defaultMessages).length === 0) {
      void loadLocaleMessages(DEFAULT_LOCALE as AppLocale).then((catalog) => {
        if (active) {
          setDefaultMessages(catalog);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [defaultMessages]);

  const setLocale = useCallback((nextLocale: AppLocale | string) => {
    const normalized = normalizeAppLocale(nextLocale);
    if (normalized === locale) {
      return;
    }
    void loadLocaleMessages(normalized).then((catalog) => {
      setCurrentMessages(catalog);
      setLocaleState(normalized);
    });
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const t = (key: string, params?: TranslationParams, defaultValue?: string) => {
      // 缺 key 时优先用显式 defaultValue（供动态 key 或尚未落词条的场景兜底），
      // 再退回 key 本身，避免把原始 key 直接暴露给用户。
      const template = currentMessages[key] ?? defaultMessages[key] ?? defaultValue ?? key;
      return fillTemplate(locale, template, params);
    };

    const formatDateTime = (
      value: string | number | Date | null | undefined,
      options: Intl.DateTimeFormatOptions = {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      },
    ) => {
      if (value == null || value === '') {
        return t('common.none');
      }
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) {
        return String(value);
      }
      return new Intl.DateTimeFormat(locale, options).format(date);
    };

    const formatNumber = (value: number | null | undefined, options?: Intl.NumberFormatOptions) => {
      if (value == null || Number.isNaN(value)) {
        return t('common.none');
      }
      return new Intl.NumberFormat(locale, options).format(value);
    };

    const formatRelativeTime = (value: string | number | Date | null | undefined) => {
      if (value == null || value === '') {
        return t('common.none');
      }
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) {
        return String(value);
      }
      return formatRelativeDiff(locale, date.getTime() - Date.now());
    };

    return {
      locale,
      locales: SUPPORTED_LOCALES,
      setLocale,
      t,
      formatDateTime,
      formatNumber,
      formatRelativeTime,
    };
  }, [currentMessages, defaultMessages, locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
      throw new Error('useI18n must be used within LocaleProvider');
  }
  return context;
}

export function translateInLocale(locale: AppLocale, key: string, params?: TranslationParams) {
  return fillTemplate(locale, getTemplate(locale, key), params);
}
