import * as React from 'react';
import { api } from '../lib/api';
import { useT } from '../i18n';
import { useAuthStore } from '../store/useAuthStore';
import { BrandLogo } from '../components/BrandLogo';
import { LanguageMenu, ThemeMenu } from '../components/PreferenceMenus';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SegmentedControl } from '../components/ui/tabs';
import { CardResize, TextSwap } from '../components/ui/transitions';

export function AuthView() {
  const { t } = useT();
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);

  const [allowRegistration, setAllowRegistration] = React.useState(true);
  const [mode, setMode] = React.useState<'login' | 'register'>('login');
  const [username, setUsername] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [shakeKey, setShakeKey] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    api.authConfig().then((cfg) => {
      if (cancelled) return;
      setAllowRegistration(cfg.allowRegistration);
      if (!cfg.allowRegistration) {
        setMode('login');
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveMode: 'login' | 'register' = allowRegistration ? mode : 'login';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      if (effectiveMode === 'login') {
        await login(username.trim(), password);
      } else {
        await register(username.trim(), displayName.trim() || username.trim(), password);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.auth.invalidCredentials);
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      {/* Top minimal utility menus (Theme dropdown + Language dropdown) */}
      <div className="flex h-12 items-center justify-end gap-1 px-4">
        <ThemeMenu side="bottom" align="end" size="iconSm" testId="auth-theme-toggle" />
        <LanguageMenu side="bottom" align="end" size="sm" showLabel testId="auth-lang-toggle" />
      </div>

      {/* Centered auth panel */}
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-[360px] rounded-[8px] border border-gray-6 bg-card p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-7 w-7" />
            <h1 className="text-title font-semibold text-gray-12">{t.brand.full}</h1>
          </div>

          {allowRegistration && (
            <SegmentedControl
              value={effectiveMode}
              onChange={(next) => {
                setMode(next);
                setErrorMsg(null);
              }}
              layoutId="auth-mode-seg"
              className="w-full"
              options={[
                { value: 'login', label: t.auth.login },
                { value: 'register', label: t.auth.register },
              ]}
            />
          )}

          <CardResize>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-11">{t.auth.username}</label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                  autoFocus
                  data-testid="auth-username"
                />
              </div>

              {effectiveMode === 'register' && (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-11">{t.auth.displayName}</label>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    autoComplete="name"
                    required
                    data-testid="auth-displayname"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-11">{t.auth.password}</label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={effectiveMode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  data-testid="auth-password"
                />
              </div>

              {errorMsg && (
                <div
                  key={shakeKey}
                  className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-1.5 text-xs text-crimson-11"
                >
                  {errorMsg}
                </div>
              )}

              <Button
                variant="primary"
                size="lg"
                type="submit"
                className="w-full"
                disabled={submitting}
                data-testid="auth-submit"
              >
                <TextSwap textKey={submitting ? 'loading' : effectiveMode}>
                  {submitting
                    ? t.common.loading
                    : effectiveMode === 'login'
                      ? t.auth.loginAction
                      : t.auth.registerAction}
                </TextSwap>
              </Button>
            </form>
          </CardResize>
        </div>
      </div>
    </div>
  );
}
