import { Check, ChevronDown, Languages, Monitor, Moon, Sun } from 'lucide-react';
import { useT } from '../i18n';
import { useUiStore, type Locale, type ThemeMode } from '../store/useUiStore';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

const LOCALES: Array<{ value: Locale; label: string }> = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en-US', label: 'English' },
];

export function ThemeMenu({
  side = 'bottom',
  align = 'end',
  size = 'iconSm',
  showLabel = false,
  testId = 'theme-menu-trigger',
}: {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  size?: 'icon' | 'iconSm' | 'sm' | 'md';
  showLabel?: boolean;
  testId?: string;
}) {
  const { t } = useT();
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);

  const items: Array<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
    { value: 'light', label: t.common.light, icon: Sun },
    { value: 'dark', label: t.common.dark, icon: Moon },
    { value: 'system', label: t.common.system, icon: Monitor },
  ];

  const ActiveIcon = theme === 'dark' ? Moon : theme === 'system' ? Monitor : Sun;
  const activeLabel =
    theme === 'dark' ? t.common.dark : theme === 'system' ? t.common.system : t.common.light;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={showLabel ? 'secondary' : 'ghost'}
          size={size}
          aria-label={t.settings.theme}
          data-testid={testId}
        >
          <ActiveIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
          {showLabel && (
            <>
              <span>{activeLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align} sideOffset={6} className="min-w-[144px]">
        {items.map((item) => {
          const Icon = item.icon;
          const active = theme === item.value;
          return (
            <DropdownMenuItem
              key={item.value}
              onClick={() => setTheme(item.value)}
              className="justify-between"
              data-testid={`theme-option-${item.value}`}
            >
              <span className="flex items-center gap-2">
                <Icon className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                <span>{item.label}</span>
              </span>
              {active && <Check className="h-3.5 w-3.5 text-gray-12" strokeWidth={1.75} />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function LanguageMenu({
  side = 'bottom',
  align = 'end',
  size = 'iconSm',
  showLabel = false,
  testId = 'lang-menu-trigger',
}: {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  size?: 'icon' | 'iconSm' | 'sm' | 'md';
  showLabel?: boolean;
  testId?: string;
}) {
  const { t, locale, setLocale } = useT();
  const activeLabel = LOCALES.find((l) => l.value === locale)?.label ?? '简体中文';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={showLabel ? 'secondary' : 'ghost'}
          size={size}
          aria-label={t.common.language}
          data-testid={testId}
        >
          <Languages className="h-3.5 w-3.5" strokeWidth={1.5} />
          {showLabel && (
            <>
              <span>{activeLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align} sideOffset={6} className="min-w-[140px]">
        {LOCALES.map((item) => {
          const active = locale === item.value;
          return (
            <DropdownMenuItem
              key={item.value}
              onClick={() => setLocale(item.value)}
              className="justify-between"
              data-testid={`lang-option-${item.value}`}
            >
              <span>{item.label}</span>
              {active && <Check className="h-3.5 w-3.5 text-gray-12" strokeWidth={1.75} />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
