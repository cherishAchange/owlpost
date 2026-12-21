import { browser } from 'wxt/browser';
import {
  languageKey, preference, resolveLanguage, translate, translateKnown,
  type Argument, type Key, type Language, type Preference,
} from './i18n.ts';
import { message, sites, type Site } from './model.ts';

// Each panel and isolated content script owns one live locale. The service
// worker gets the preview locale with the request, never from mutable state.
export let language: Language = 'zh-CN';
export const t = (key: Key, ...args: Argument[]) => translate(language, key, ...args);
export const siteName = (site: Site) => site === 'doubao' ? t('豆包') : sites[site].name;
export const errorText = (e: unknown) => translateKnown(language, message(e));

export async function watchLanguage(onChange: (choice: Preference) => void) {
  const locale = browser.i18n.getUILanguage();
  const storage = browser.storage;
  let received = false;
  const apply = (value: unknown) => {
    received = true;
    language = resolveLanguage(value, locale);
    onChange(preference(value));
  };
  const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes[languageKey]) apply(changes[languageKey].newValue);
  };
  storage.onChanged.addListener(changed);
  const initial: Record<string, unknown> = await storage.local.get(languageKey).catch(() => ({}));
  if (!received) apply(initial[languageKey]);
  return () => {
    if (browser.runtime?.id) storage.onChanged.removeListener(changed);
  };
}

// Only review labels are preset keys. Follow-up text, titles and notes belong to the user.
export function reviewLabel(label: string) {
  switch (label) {
    case '核对事实':
    case '找找例外':
    case '换个角度':
    case '自定义检视':
      return t(label);
    default:
      return label;
  }
}
