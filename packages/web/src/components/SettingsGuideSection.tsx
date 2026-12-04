import { ArrowRight, Plus, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { useT } from '../i18n';
import { useUiStore } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from './ui/card';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { DuotoneIcon } from './icons/KubaiIcons';

/**
 * In-App User Guide / Tutorial in Settings (`使用说明`).
 * Scannable monochrome editorial cards with quick actions, AA rules,
 * productivity tips, and self-hosting security configuration reference.
 */
export function SettingsGuideSection() {
  const { t } = useT();
  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const navigate = useUiStore((s) => s.navigate);

  return (
    <div className="space-y-4" data-testid="settings-guide-section">
      {/* 1. Quick Start 4 Steps */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DuotoneIcon name="guide" size={16} className="text-gray-12" />
            <span className="text-base font-semibold text-gray-12">
              {t.guide.quickStartTitle}
            </span>
            <Badge variant="neutral">{t.guide.quickStartExample}</Badge>
          </div>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {t.guide.steps.map((step, idx) => (
              <div
                key={step.title}
                className="flex items-start gap-3 rounded-[8px] border border-gray-6 bg-well/60 p-3"
              >
                <span className="money-num flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gray-6 bg-card text-xs font-semibold text-gray-12">
                  0{idx + 1}
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="text-base font-semibold text-gray-12">{step.title}</div>
                  <p className="text-xs leading-relaxed text-gray-11">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-gray-6 pt-3">
            <Button
              variant="primary"
              size="sm"
              onClick={() => openTxEditor()}
              data-testid="guide-action-new-entry"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{t.guide.actionNewEntry}</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('aa', 'balances')}
              data-testid="guide-action-aa"
            >
              <span>{t.guide.actionGoAA}</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('settings', 'preferences')}
              data-testid="guide-action-prefs"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t.guide.actionGoPrefs}</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('settings', 'ai')}
              data-testid="guide-action-ai"
            >
              <DuotoneIcon name="ai" size={14} />
              <span>{t.ai.title}</span>
            </Button>
          </div>
        </PanelBody>
      </Panel>

      {/* 2. AA Split & Audit Rules */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <DuotoneIcon name="split" size={16} className="text-gray-12" />
            <span className="text-base font-semibold text-gray-12">{t.guide.aaRulesTitle}</span>
          </div>
        </PanelHeader>
        <PanelBody>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {t.guide.aaRules.map((item) => (
              <div
                key={item.title}
                className="space-y-1 rounded-[8px] border border-gray-6 bg-card p-3"
              >
                <div className="text-base font-medium text-gray-12">{item.title}</div>
                <p className="text-xs leading-relaxed text-gray-11">{item.desc}</p>
              </div>
            ))}
          </div>
        </PanelBody>
      </Panel>

      {/* 3. Productivity Tools */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <DuotoneIcon name="templates" size={16} className="text-gray-12" />
            <span className="text-base font-semibold text-gray-12">{t.guide.toolsTitle}</span>
          </div>
        </PanelHeader>
        <PanelBody>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {t.guide.tools.map((item) => (
              <div
                key={item.title}
                className="space-y-1 rounded-[8px] border border-gray-6 bg-card p-3"
              >
                <div className="text-base font-medium text-gray-12">{item.title}</div>
                <p className="text-xs leading-relaxed text-gray-11">{item.desc}</p>
              </div>
            ))}
          </div>
        </PanelBody>
      </Panel>

      {/* 4. Self-Hosting & Data Safety */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-gray-12" strokeWidth={1.6} />
            <span className="text-base font-semibold text-gray-12">{t.guide.securityTitle}</span>
          </div>
        </PanelHeader>
        <div className="divide-y divide-gray-6">
          {t.guide.securityItems.map((item) => (
            <div key={item.title} className="space-y-1 px-4 py-3">
              <div className="text-base font-medium text-gray-12">{item.title}</div>
              <p className="text-xs leading-relaxed text-gray-11">{item.desc}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
