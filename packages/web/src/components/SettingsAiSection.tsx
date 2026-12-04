import * as React from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Plus,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { copyToClipboard } from '../lib/clipboard';
import { formatDateTime } from '../lib/format';
import type { ApiKeyDTO } from '../lib/types';
import { formatTemplate, useT } from '../i18n';
import { useAuthStore } from '../store/useAuthStore';
import { useUiStore } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Dialog, DialogContent, DialogHeader } from './ui/dialog';
import { PanelRowsSkeleton } from './ui/skeleton';
import { SmoothCollapse, TextSwap } from './ui/transitions';
import { DuotoneIcon } from './icons/KubaiIcons';

function buildAiPrompt({
  origin,
  username,
  locale,
  apiKeySecret,
}: {
  origin: string;
  username: string;
  locale: 'zh-CN' | 'en-US';
  apiKeySecret?: string | null;
}): string {
  const docsUrl = `${origin}/llms.txt`;
  if (locale === 'en-US') {
    const authBlock = apiKeySecret
      ? `Auth Header: X-API-Key: ${apiKeySecret}`
      : `Auth: HTTP Basic Auth with username "${username}" and my password (curl -u "${username}:<PASSWORD>"), or X-API-Key header.`;
    return [
      `You are connected to my BookIsle bookkeeping & AA bill-splitting server.`,
      ``,
      `Service URL: ${origin}`,
      `Full API Spec: ${docsUrl}`,
      authBlock,
      ``,
      `Key Endpoints:`,
      `- GET ${origin}/api/ai/context (read ledgers, members, categories, accounts, current AA balances)`,
      `- POST ${origin}/api/ai/record (create expense/income/transfer/refund/reimbursement with optional AA split)`,
      `- GET ${origin}/api/ai/summary?month=YYYY-MM (query spending summary, AA balances, recent transactions)`,
      `- POST ${origin}/api/ai/settle (record full or partial AA debt settlement)`,
      ``,
      `Rules:`,
      `1. Always call GET /api/ai/context first when unsure about ledger, member, or category names.`,
      `2. Pass amounts in Yuan as strings or numbers (e.g. "4800" or "33.50").`,
      `3. Use "me" / "self" for me; all AA splits use exact integer cents with Largest Remainder Method.`,
    ].join('\n');
  }

  const authBlock = apiKeySecret
    ? `认证请求头: X-API-Key: ${apiKeySecret}`
    : `认证方式: HTTP Basic Auth，用户 ID 为 "${username}"（curl -u "${username}:<我的密码>"），或使用 X-API-Key 请求头。`;

  return [
    `你已接入我的「簿屿 BookIsle」记账与 AA 分账服务，请按以下接口直接帮我记账、查账和结算。`,
    ``,
    `服务地址: ${origin}`,
    `完整接口规范: ${docsUrl}`,
    authBlock,
    ``,
    `常用接口:`,
    `- GET ${origin}/api/ai/context （查看账本、成员、分类、账户与当前 AA 余额）`,
    `- POST ${origin}/api/ai/record （记一笔支出/收入/转账/退款/报销，支持单人/多人付款及 AA 分摊）`,
    `- GET ${origin}/api/ai/summary?month=YYYY-MM （按月或年汇总收支、分类与待结明细）`,
    `- POST ${origin}/api/ai/settle （记录全额或部分 AA 结算）`,
    ``,
    `使用说明:`,
    `1. 不确定账本、成员或分类名称时，请先调用 GET /api/ai/context 获取上下文。`,
    `2. 金额直接传元单位字符串或数字（如 "4800" 或 "33.50"）。`,
    `3. "我" / "me" 自动映射到当前登录账号，所有 AA 分账均按整数分与最大余数法精确计算。`,
  ].join('\n');
}

export function SettingsAiSection() {
  const { t, locale } = useT();
  const user = useAuthStore((s) => s.user);
  const pushToast = useUiStore((s) => s.pushToast);

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3480';
  const docsUrl = `${origin}/llms.txt`;
  const username = user?.username || 'username';

  const [apiKeys, setApiKeys] = React.useState<ApiKeyDTO[]>([]);
  const [loadingKeys, setLoadingKeys] = React.useState(true);
  const [keyName, setKeyName] = React.useState('');
  const [creatingKey, setCreatingKey] = React.useState(false);
  const [createdSecret, setCreatedSecret] = React.useState<string | null>(null);
  const [createdKeyName, setCreatedKeyName] = React.useState<string>('');
  const [revokeTarget, setRevokeTarget] = React.useState<ApiKeyDTO | null>(null);
  const [revokingBusy, setRevokingBusy] = React.useState(false);

  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const copyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const loadApiKeys = React.useCallback(async () => {
    setLoadingKeys(true);
    try {
      const list = await api.listApiKeys();
      setApiKeys(list);
    } catch {
      // ignore initial fetch error
    } finally {
      setLoadingKeys(false);
    }
  }, []);

  React.useEffect(() => {
    void loadApiKeys();
  }, [loadApiKeys]);

  const handleCopy = async (id: string, text: string, toastMessage?: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
      pushToast(toastMessage ?? t.common.copied, 'jade');
    } else {
      pushToast(text, 'neutral');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingKey(true);
    try {
      const res = await api.createApiKey({ name: keyName.trim() || undefined });
      setCreatedSecret(res.secret);
      setCreatedKeyName(res.apiKey.name);
      setKeyName('');
      setApiKeys((prev) => [res.apiKey, ...prev]);
      pushToast(t.ai.keyCreated, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevokingBusy(true);
    try {
      await api.revokeApiKey(revokeTarget.id);
      setApiKeys((prev) => prev.filter((k) => k.id !== revokeTarget.id));
      setRevokeTarget(null);
      pushToast(t.ai.keyRevoked, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setRevokingBusy(false);
    }
  };

  const contextCurl = `curl -u "${username}:<PASSWORD>" "${origin}/api/ai/context"`;
  const recordCurl = `curl -u "${username}:<PASSWORD>" -X POST "${origin}/api/ai/record" -H "Content-Type: application/json" -d '{"amount":"100","category":"餐饮美食","note":"聚餐","aa":{"mode":"equal","payer":"我"}}'`;

  return (
    <div className="space-y-4" data-testid="settings-ai-section">
      {/* 1. Connection Endpoints + One-Click Copy AI Prompt */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <DuotoneIcon name="ai" size={16} className="text-gray-12" />
            <span className="text-base font-semibold text-gray-12">{t.ai.endpointsTitle}</span>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              void handleCopy(
                'ai-prompt',
                buildAiPrompt({
                  origin,
                  username,
                  locale,
                  apiKeySecret: createdSecret,
                }),
                t.ai.promptCopied,
              )
            }
            data-testid="ai-copy-prompt-btn"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />
            <TextSwap textKey={copiedId === 'ai-prompt' ? 'copied' : 'copy'}>
              {copiedId === 'ai-prompt' ? t.common.copied : t.ai.copyPrompt}
            </TextSwap>
          </Button>
        </PanelHeader>

        <div className="divide-y divide-gray-6">
          <div className="flex items-center justify-between gap-2 px-4 py-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-xs text-gray-11">{t.ai.serviceUrl}</div>
              <code
                className="block truncate font-mono text-base text-gray-12"
                data-testid="ai-service-url"
              >
                {origin}
              </code>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              onClick={() => void handleCopy('service-url', origin)}
              data-testid="ai-copy-service-url"
            >
              {copiedId === 'service-url' ? (
                <Check className="h-3.5 w-3.5 text-jade-11" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
              <span>{copiedId === 'service-url' ? t.common.copied : t.common.copy}</span>
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 px-4 py-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-xs text-gray-11">{t.ai.docsUrl}</div>
              <code
                className="block truncate font-mono text-base text-gray-12"
                data-testid="ai-docs-url"
              >
                {docsUrl}
              </code>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              onClick={() => void handleCopy('docs-url', docsUrl)}
              data-testid="ai-copy-docs-url"
            >
              {copiedId === 'docs-url' ? (
                <Check className="h-3.5 w-3.5 text-jade-11" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
              <span>{copiedId === 'docs-url' ? t.common.copied : t.common.copy}</span>
            </Button>
          </div>
        </div>
      </Panel>

      {/* 2. Method 1: HTTP Basic Auth */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-gray-12" strokeWidth={1.6} />
            <span className="text-base font-semibold text-gray-12">{t.ai.basicAuthTitle}</span>
          </div>
        </PanelHeader>
        <PanelBody className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-gray-11">{t.ai.basicContextLabel}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleCopy('curl-context', contextCurl)}
                data-testid="ai-copy-basic-context"
              >
                {copiedId === 'curl-context' ? (
                  <Check className="h-3.5 w-3.5 text-jade-11" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
                <span>{copiedId === 'curl-context' ? t.common.copied : t.common.copy}</span>
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-[7px] border border-gray-6 bg-well px-3 py-2 font-mono text-xs text-gray-12">
              <code>{contextCurl}</code>
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-gray-11">{t.ai.basicRecordLabel}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleCopy('curl-record', recordCurl)}
                data-testid="ai-copy-basic-record"
              >
                {copiedId === 'curl-record' ? (
                  <Check className="h-3.5 w-3.5 text-jade-11" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
                <span>{copiedId === 'curl-record' ? t.common.copied : t.common.copy}</span>
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-[7px] border border-gray-6 bg-well px-3 py-2 font-mono text-xs text-gray-12">
              <code>{recordCurl}</code>
            </pre>
          </div>
        </PanelBody>
      </Panel>

      {/* 3. Method 2: Personal Revocable API Keys */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-gray-12" strokeWidth={1.6} />
            <span className="text-base font-semibold text-gray-12">{t.ai.apiKeysTitle}</span>
            <Badge variant="neutral" className="money-num">
              {apiKeys.length}
            </Badge>
          </div>
        </PanelHeader>

        {/* One-time newly created secret box */}
        <SmoothCollapse open={Boolean(createdSecret)}>
          {createdSecret && (
            <div
              className="space-y-2.5 border-b border-gray-6 bg-well px-4 py-3"
              data-testid="ai-new-key-box"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-amber-11">{t.ai.newKeyNotice}</span>
                {createdKeyName && <Badge variant="neutral">{createdKeyName}</Badge>}
              </div>
              <code
                className="block break-all rounded-[6px] border border-gray-6 bg-card px-3 py-2 font-mono text-xs font-semibold text-gray-12"
                data-testid="ai-new-key-secret"
              >
                {createdSecret}
              </code>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopy('new-key-secret', createdSecret)}
                  data-testid="ai-copy-new-key-btn"
                >
                  {copiedId === 'new-key-secret' ? (
                    <Check className="h-3.5 w-3.5 text-jade-11" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                  )}
                  <span>{copiedId === 'new-key-secret' ? t.common.copied : t.ai.copyKey}</span>
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() =>
                    void handleCopy(
                      'new-key-prompt',
                      buildAiPrompt({
                        origin,
                        username,
                        locale,
                        apiKeySecret: createdSecret,
                      }),
                      t.ai.promptCopied,
                    )
                  }
                  data-testid="ai-copy-key-prompt-btn"
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span>
                    {copiedId === 'new-key-prompt' ? t.common.copied : t.ai.copyPromptWithKey}
                  </span>
                </Button>
              </div>
            </div>
          )}
        </SmoothCollapse>

        {/* Active API Keys List */}
        {loadingKeys ? (
          <div className="p-3">
            <PanelRowsSkeleton rows={2} />
          </div>
        ) : apiKeys.length === 0 ? (
          <PanelBody className="py-6 text-center text-xs text-gray-11">{t.ai.noKeys}</PanelBody>
        ) : (
          <div className="divide-y divide-gray-6" data-testid="ai-keys-list">
            {apiKeys.map((key) => (
              <div
                key={key.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                data-testid={`ai-key-row-${key.id}`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-base font-medium text-gray-12">{key.name}</span>
                    <code className="rounded-[4px] border border-gray-6 bg-well px-1.5 py-0.5 font-mono text-xs text-gray-11">
                      {key.keyPrefix.endsWith('...') ? key.keyPrefix : `${key.keyPrefix}...`}
                    </code>
                  </div>
                  <div className="money-num flex flex-wrap items-center gap-3 text-xs text-gray-11">
                    <span>
                      {t.ai.createdAt} {formatDateTime(key.createdAt)}
                    </span>
                    <span>
                      {t.ai.lastUsed}{' '}
                      {key.lastUsedAt ? formatDateTime(key.lastUsedAt) : t.ai.neverUsed}
                    </span>
                  </div>
                </div>

                <Button
                  variant="destructiveSoft"
                  size="sm"
                  onClick={() => setRevokeTarget(key)}
                  data-testid={`ai-revoke-key-${key.id}`}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>{t.ai.revoke}</span>
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Create Key Form */}
        <form
          onSubmit={handleCreateKey}
          className="flex flex-wrap items-center gap-2 border-t border-gray-6 bg-rail px-4 py-2.5"
        >
          <Input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder={t.ai.keyNamePlaceholder}
            className="h-7 min-w-[180px] flex-1 text-xs"
            data-testid="ai-key-name-input"
          />
          <Button
            variant="primary"
            size="sm"
            type="submit"
            disabled={creatingKey}
            data-testid="ai-generate-key-btn"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
            <TextSwap textKey={creatingKey ? 'creating' : 'create'}>
              {creatingKey ? t.common.loading : t.ai.generateKey}
            </TextSwap>
          </Button>
        </form>
      </Panel>

      {/* Frosted Confirmation Dialog for Revoking API Key */}
      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(o) => {
          if (!o && !revokingBusy) setRevokeTarget(null);
        }}
      >
        <DialogContent size="sm" data-testid="revoke-key-dialog">
          <DialogHeader
            title={t.ai.confirmRevokeTitle}
            onClose={() => !revokingBusy && setRevokeTarget(null)}
          />
          <div className="space-y-4 p-4">
            <p className="text-base text-gray-12">
              {revokeTarget
                ? formatTemplate(t.ai.confirmRevokeBody, { name: revokeTarget.name })
                : ''}
            </p>
            <div className="flex justify-end gap-2 border-t border-gray-6 pt-3">
              <Button
                variant="secondary"
                onClick={() => setRevokeTarget(null)}
                disabled={revokingBusy}
              >
                {t.common.cancel}
              </Button>
              <Button
                variant="destructiveSoft"
                onClick={() => void handleConfirmRevoke()}
                disabled={revokingBusy}
                data-testid="confirm-revoke-key-btn"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{revokingBusy ? t.common.loading : t.ai.revoke}</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
