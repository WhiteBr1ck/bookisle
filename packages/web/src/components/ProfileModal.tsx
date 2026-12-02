import * as React from 'react';
import { Check, Copy, KeyRound, User as UserIcon } from 'lucide-react';
import { getInitials } from '../lib/format';
import { useT } from '../i18n';
import { useAuthStore } from '../store/useAuthStore';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Dialog, DialogContent, DialogHeader } from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SegmentedControl } from './ui/tabs';
import { CardResize, TextSwap } from './ui/transitions';

type ProfileTab = 'basic' | 'password';

const USERNAME_RE = /^[a-z0-9._-]{3,64}$/;

export function ProfileModal() {
  const { t } = useT();
  const open = useUiStore((s) => s.profileModalOpen);
  const setOpen = useUiStore((s) => s.setProfileModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const user = useAuthStore((s) => s.user);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const changePassword = useAuthStore((s) => s.changePassword);
  const refreshLedgerMeta = useLedgerStore((s) => s.refreshLedgerMeta);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  const [tab, setTab] = React.useState<ProfileTab>('basic');

  // Basic info state
  const [username, setUsername] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [profileShakeKey, setProfileShakeKey] = React.useState(0);
  const [copiedUid, setCopiedUid] = React.useState(false);

  // Password state
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [savingPwd, setSavingPwd] = React.useState(false);
  const [pwdError, setPwdError] = React.useState<string | null>(null);
  const [pwdShakeKey, setPwdShakeKey] = React.useState(0);

  const copyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  React.useEffect(() => {
    if (!open || !user) return;
    setTab('basic');
    setUsername(user.username ?? '');
    setDisplayName(user.displayName ?? '');
    setProfileError(null);
    setCopiedUid(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwdError(null);
  }, [open, user]);

  if (!user) return null;

  const handleCopyUid = async () => {
    const text = user.id;
    let ok = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedUid(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedUid(false), 1800);
      pushToast(t.common.copied, 'jade');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedUsername = username.trim().toLowerCase();
    const trimmedDisplay = displayName.trim();

    if (!USERNAME_RE.test(normalizedUsername)) {
      setProfileError(t.profile.usernameInvalid);
      setProfileShakeKey((k) => k + 1);
      return;
    }
    if (!trimmedDisplay) {
      setProfileError(t.profile.displayNameRequired);
      setProfileShakeKey((k) => k + 1);
      return;
    }

    setSavingProfile(true);
    setProfileError(null);
    try {
      await updateProfile({
        username: normalizedUsername,
        displayName: trimmedDisplay,
      });
      setUsername(normalizedUsername);
      setDisplayName(trimmedDisplay);
      await refreshLedgerMeta().catch(() => undefined);
      bumpRevision();
      pushToast(t.profile.profileSaved, 'jade');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Update failed');
      setProfileShakeKey((k) => k + 1);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setPwdError(t.profile.currentPasswordRequired);
      setPwdShakeKey((k) => k + 1);
      return;
    }
    if (newPassword.length < 6) {
      setPwdError(t.profile.passwordTooShort);
      setPwdShakeKey((k) => k + 1);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError(t.profile.passwordMismatch);
      setPwdShakeKey((k) => k + 1);
      return;
    }

    setSavingPwd(true);
    setPwdError(null);
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast(t.profile.passwordUpdated, 'jade');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Password update failed');
      setPwdShakeKey((k) => k + 1);
    } finally {
      setSavingPwd(false);
    }
  };

  const previewInitials = getInitials(displayName.trim() || username.trim() || user.username || 'U');

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="sm" data-testid="profile-modal">
        <DialogHeader title={t.profile.title} onClose={() => setOpen(false)} />

        <div className="space-y-4 overflow-y-auto p-4">
          {/* Concentric Segmented Tab Switcher */}
          <SegmentedControl
            value={tab}
            onChange={(next) => {
              setTab(next);
              setProfileError(null);
              setPwdError(null);
            }}
            layoutId="profile-modal-tabs"
            className="w-full"
            options={[
              { value: 'basic', label: t.profile.tabBasic },
              { value: 'password', label: t.profile.tabPassword },
            ]}
          />

          <CardResize>
            {tab === 'basic' ? (
              <form
                onSubmit={handleSaveProfile}
                className="space-y-4"
                data-testid="profile-basic-form"
              >
                {/* Live Monochrome Avatar Header + Copyable UID */}
                <div className="flex items-center gap-3 rounded-[8px] border border-gray-6 bg-well/70 p-3">
                  <div className="t-avatar-item flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gray-6 bg-gray-12 text-base font-semibold text-gray-1">
                    {previewInitials}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="truncate text-base font-semibold text-gray-12">
                      {displayName.trim() || user.displayName}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-11">
                      <span className="truncate font-mono">
                        @{username.trim().toLowerCase() || user.username}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyUid}
                        className="t-btn inline-flex items-center gap-1 rounded-[4px] border border-gray-6 bg-card px-1.5 py-0.5 text-xs text-gray-11 hover:border-gray-7 hover:text-gray-12"
                        title={user.id}
                        data-testid="profile-copy-uid"
                      >
                        <span className="money-num">UID {user.id.slice(0, 8)}</span>
                        {copiedUid ? (
                          <Check className="h-3 w-3 text-jade-11" strokeWidth={1.8} />
                        ) : (
                          <Copy className="h-3 w-3" strokeWidth={1.5} />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Separate Editable User ID (username) */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-12">
                    {t.profile.usernameLabel}
                  </label>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    placeholder={t.profile.usernameLabel}
                    className="font-mono"
                    data-testid="profile-username-input"
                  />
                  <p className="text-xs text-gray-10">{t.profile.usernameHint}</p>
                </div>

                {/* Separate Editable Display Name */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-12">
                    {t.profile.displayNameLabel}
                  </label>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t.profile.displayNameLabel}
                    data-testid="profile-displayname-input"
                  />
                  <p className="text-xs text-gray-10">{t.profile.displayNameHint}</p>
                </div>

                {profileError && (
                  <div
                    key={profileShakeKey}
                    className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-1.5 text-xs text-crimson-11"
                    data-testid="profile-basic-error"
                  >
                    {profileError}
                  </div>
                )}

                <div className="flex justify-end gap-2 border-t border-gray-6 pt-3">
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={() => setOpen(false)}
                    disabled={savingProfile}
                  >
                    {t.common.cancel}
                  </Button>
                  <Button
                    variant="primary"
                    type="submit"
                    disabled={savingProfile}
                    data-testid="profile-save-btn"
                  >
                    <UserIcon className="h-3.5 w-3.5" strokeWidth={1.6} />
                    <TextSwap textKey={savingProfile ? 'saving' : 'save'}>
                      {savingProfile ? t.common.loading : t.profile.saveProfile}
                    </TextSwap>
                  </Button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={handleChangePassword}
                className="space-y-3.5"
                data-testid="profile-password-form"
              >
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-12">
                    {t.profile.currentPassword}
                  </label>
                  <Input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    data-testid="profile-current-password"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-12">
                    {t.profile.newPassword}
                  </label>
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    data-testid="profile-new-password"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-12">
                    {t.profile.confirmPassword}
                  </label>
                  <Input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    data-testid="profile-confirm-password"
                  />
                </div>

                {pwdError && (
                  <div
                    key={pwdShakeKey}
                    className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-1.5 text-xs text-crimson-11"
                    data-testid="profile-password-error"
                  >
                    {pwdError}
                  </div>
                )}

                <div className="flex justify-end gap-2 border-t border-gray-6 pt-3">
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={() => setOpen(false)}
                    disabled={savingPwd}
                  >
                    {t.common.cancel}
                  </Button>
                  <Button
                    variant="primary"
                    type="submit"
                    disabled={savingPwd}
                    data-testid="profile-password-submit"
                  >
                    <KeyRound className="h-3.5 w-3.5" strokeWidth={1.6} />
                    <TextSwap textKey={savingPwd ? 'saving' : 'update'}>
                      {savingPwd ? t.common.loading : t.profile.updatePassword}
                    </TextSwap>
                  </Button>
                </div>
              </form>
            )}
          </CardResize>
        </div>
      </DialogContent>
    </Dialog>
  );
}
