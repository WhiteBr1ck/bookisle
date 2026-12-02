import { zhCN } from './zh-CN';
import { enUS } from './en-US';
import { useUiStore } from '../store/useUiStore';

export type Locale = 'zh-CN' | 'en-US';

export const dictionaries = {
  'zh-CN': zhCN,
  'en-US': enUS,
} as const;

export function formatTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`,
  );
}

export function useT() {
  const locale = useUiStore((s) => s.locale);
  const setLocale = useUiStore((s) => s.setLocale);
  const t = dictionaries[locale];
  return { t, locale, setLocale };
}
