import * as React from 'react';
import { Download, Printer, RotateCw } from 'lucide-react';
import { formatMoney, formatShortDate } from '../lib/format';
import type { TransactionDTO } from '../lib/types';
import { cn } from '../lib/utils';
import { useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Dialog, DialogContent, DialogHeader } from './ui/dialog';
import { Button } from './ui/button';

/**
 * Generates deterministic Code-128 style bar widths from transaction ID.
 */
function buildBarcodeBars(seed: string): Array<{ x: number; w: number }> {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4;
  // Left guard bars
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 1 });
  cursor += 3;

  // Fill symmetrically edge-to-edge right up to right guard bars
  let step = 0;
  while (cursor + 4 < 212) {
    hash = Math.imul(hash ^ (step + 17), 16777619) >>> 0;
    const w = (hash % 3) + 1;
    const gap = ((hash >>> 4) % 2) + 1;
    if (cursor + w > 211) break;
    bars.push({ x: cursor, w });
    cursor += w + gap;
    step += 1;
  }

  // Right guard bars
  bars.push({ x: 214, w: 1 });
  bars.push({ x: 217, w: 2 });
  return bars;
}

/**
 * Serrated zigzag torn thermal paper edge SVG.
 */
function SerratedEdge({ flip }: { flip?: boolean }) {
  const teeth = 28;
  const width = 320;
  const step = width / teeth;
  const pts: string[] = [];
  if (flip) {
    pts.push('M0,0');
    for (let i = 0; i < teeth; i += 1) {
      const xMid = (i + 0.5) * step;
      const xEnd = (i + 1) * step;
      pts.push(`L${xMid.toFixed(1)},7 L${xEnd.toFixed(1)},0`);
    }
    pts.push('Z');
  } else {
    pts.push('M0,7');
    for (let i = 0; i < teeth; i += 1) {
      const xMid = (i + 0.5) * step;
      const xEnd = (i + 1) * step;
      pts.push(`L${xMid.toFixed(1)},0 L${xEnd.toFixed(1)},7`);
    }
    pts.push('Z');
  }

  return (
    <svg
      viewBox={`0 0 ${width} 7`}
      preserveAspectRatio="none"
      className="block h-[7px] w-full"
      aria-hidden="true"
    >
      <path d={pts.join(' ')} fill="#FAF8F2" />
    </svg>
  );
}

export function ReceiptPrinterModal() {
  const { t } = useT();
  const tx = useUiStore((s) => s.receiptTx);
  const close = useUiStore((s) => s.closeReceiptModal);
  const pushToast = useUiStore((s) => s.pushToast);

  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const categories = useLedgerStore((s) => s.categories);
  const accounts = useLedgerStore((s) => s.accounts);
  const members = useLedgerStore((s) => s.members);
  const tags = useLedgerStore((s) => s.tags);

  const [feedKey, setFeedKey] = React.useState(0);
  const [feeding, setFeeding] = React.useState(true);

  React.useEffect(() => {
    if (!tx) return;
    setFeeding(true);
    const timer = window.setTimeout(() => setFeeding(false), 1180);
    return () => window.clearTimeout(timer);
  }, [tx, feedKey]);

  if (!tx) return null;

  const activeLedger = ledgers.find((l) => l.id === activeLedgerId);
  const datePart = formatShortDate(tx.occurredAt).replace(/-/g, '');
  const serial = `BI-${datePart}-${tx.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()}`;

  const catName =
    tx.categoryName ||
    (tx.categoryId ? categories.find((c) => c.id === tx.categoryId)?.name : null) ||
    t.common.none;
  const accName = (id: string | null | undefined) =>
    id ? accounts.find((a) => a.id === id)?.name ?? '' : '';
  const memberName = (id: string) => members.find((m) => m.id === id)?.displayName ?? id;

  const txTagNames = (tx.tags ?? [])
    .map((x) => x.name)
    .concat(
      (tx.tagIds ?? [])
        .filter((id) => !(tx.tags ?? []).some((x) => x.id === id))
        .map((id) => tags.find((x) => x.id === id)?.name ?? '')
        .filter(Boolean),
    );

  const isPositive = tx.type === 'income' || tx.type === 'refund';
  const isTransfer = tx.type === 'transfer';
  const amountDisplay = isPositive
    ? formatMoney(tx.amountCents, { showSign: true })
    : isTransfer
      ? formatMoney(tx.amountCents)
      : formatMoney(tx.amountCents);

  const stampText =
    tx.type === 'transfer'
      ? t.receipt.stampTransfer
      : tx.type === 'refund'
        ? t.receipt.stampRefund
        : tx.reimbursementStatus === 'pending'
          ? t.receipt.stampPending
          : tx.reimbursementStatus === 'reimbursed'
            ? t.receipt.stampReimbursed
            : t.receipt.stampPaid;

  const barcodeBars = buildBarcodeBars(`${serial}-${tx.id}`);
  const split = tx.isSplit ? tx.splitResult : null;

  const handleReprint = () => {
    setFeedKey((k) => k + 1);
  };

  const handleSavePng = () => {
    // Render crisp 2x vintage thermal paper PNG via Canvas
    const scale = 2;
    const width = 360;
    const padX = 24;
    const monoFont = '12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "PingFang SC", monospace';
    const boldMonoFont = '600 12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "PingFang SC", monospace';
    const titleFont = '700 16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "PingFang SC", monospace';
    const totalFont = '700 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "PingFang SC", monospace';

    type LineSpec =
      | { kind: 'center'; text: string; font?: string; color?: string; h: number }
      | { kind: 'kv'; left: string; right: string; bold?: boolean; color?: string; h: number }
      | { kind: 'divider'; h: number }
      | { kind: 'spacer'; h: number }
      | { kind: 'total'; left: string; right: string; h: number }
      | { kind: 'barcode'; h: number };

    const lines: LineSpec[] = [
      { kind: 'spacer', h: 18 },
      { kind: 'center', text: '簿屿 BOOKISLE', font: titleFont, h: 24 },
      { kind: 'center', text: activeLedger?.name ?? 'BookIsle', color: '#5A5852', h: 18 },
      { kind: 'center', text: `${t.receipt.serial} #${serial}`, color: '#5A5852', h: 18 },
      { kind: 'divider', h: 16 },
      { kind: 'kv', left: t.common.date, right: formatShortDate(tx.occurredAt), h: 20 },
      { kind: 'kv', left: t.common.type, right: t.tx.types[tx.type], h: 20 },
    ];

    if (isTransfer) {
      lines.push({
        kind: 'kv',
        left: t.tx.account,
        right: `${accName(tx.fromAccountId ?? tx.accountId)} -> ${accName(tx.toAccountId)}`,
        h: 20,
      });
    } else {
      lines.push({ kind: 'kv', left: t.tx.category, right: catName, h: 20 });
      if (tx.accountId) {
        lines.push({ kind: 'kv', left: t.tx.account, right: accName(tx.accountId), h: 20 });
      }
    }

    if (tx.note) {
      lines.push({ kind: 'kv', left: t.common.note, right: tx.note.slice(0, 22), h: 20 });
    }
    if (txTagNames.length > 0) {
      lines.push({
        kind: 'kv',
        left: t.tx.tags,
        right: txTagNames.map((n) => `#${n}`).join(' ').slice(0, 22),
        h: 20,
      });
    }
    if (tx.reimbursementStatus !== 'none') {
      lines.push({
        kind: 'kv',
        left: t.tx.batchReimbursement,
        right: t.tx.reimbursementStatus[tx.reimbursementStatus],
        h: 20,
      });
    }

    lines.push({ kind: 'divider', h: 16 });
    lines.push({ kind: 'total', left: t.receipt.total, right: amountDisplay, h: 30 });

    if (split) {
      lines.push({ kind: 'divider', h: 16 });
      lines.push({ kind: 'kv', left: t.receipt.payersTitle, right: '', bold: true, h: 20 });
      for (const p of split.payers) {
        lines.push({
          kind: 'kv',
          left: `  ${memberName(p.memberId)}`,
          right: formatMoney(p.amountCents),
          h: 19,
        });
      }
      lines.push({ kind: 'spacer', h: 6 });
      lines.push({
        kind: 'kv',
        left: t.receipt.sharesTitle,
        right: t.split.modes[split.mode],
        bold: true,
        h: 20,
      });
      for (const p of split.participants) {
        const remTag = p.remainderCents > 0 ? ` (+${formatMoney(p.remainderCents)})` : '';
        lines.push({
          kind: 'kv',
          left: `  ${memberName(p.memberId)}${remTag}`,
          right: formatMoney(p.amountCents),
          h: 19,
        });
      }
      if (split.remainderCents > 0 && split.remainderRecipients.length > 0) {
        lines.push({
          kind: 'kv',
          left: t.receipt.remainderLine,
          right: `${formatMoney(split.remainderCents)} -> ${split.remainderRecipients.map(memberName).join(', ')}`,
          color: '#7A5416',
          h: 20,
        });
      }
      lines.push({ kind: 'spacer', h: 6 });
      lines.push({ kind: 'kv', left: t.receipt.deltasTitle, right: '', bold: true, h: 20 });
      for (const d of split.deltas) {
        lines.push({
          kind: 'kv',
          left: `  ${memberName(d.memberId)}`,
          right:
            d.deltaCents > 0
              ? formatMoney(d.deltaCents, { showSign: true })
              : formatMoney(d.deltaCents),
          color: d.deltaCents > 0 ? '#186A4D' : d.deltaCents < 0 ? '#9E2A3B' : '#5A5852',
          h: 19,
        });
      }
    }

    lines.push({ kind: 'divider', h: 18 });
    lines.push({ kind: 'barcode', h: 48 });
    lines.push({ kind: 'center', text: `#${serial}`, color: '#5A5852', h: 18 });
    lines.push({ kind: 'spacer', h: 20 });

    const totalH = lines.reduce((acc, l) => acc + l.h, 16);
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(scale, scale);

    // Draw vintage thermal paper with serrated top & bottom edges
    const teeth = 28;
    const step = width / teeth;
    ctx.beginPath();
    ctx.moveTo(0, 7);
    for (let i = 0; i < teeth; i += 1) {
      ctx.lineTo((i + 0.5) * step, 0);
      ctx.lineTo((i + 1) * step, 7);
    }
    ctx.lineTo(width, totalH - 7);
    for (let i = teeth - 1; i >= 0; i -= 1) {
      ctx.lineTo((i + 0.5) * step, totalH);
      ctx.lineTo(i * step, totalH - 7);
    }
    ctx.closePath();
    ctx.fillStyle = '#FAF8F2';
    ctx.fill();

    // Subtle paper grain dots
    ctx.fillStyle = 'rgba(31, 31, 29, 0.03)';
    for (let gy = 10; gy < totalH - 10; gy += 6) {
      for (let gx = 8; gx < width - 8; gx += 9) {
        if ((gx * 7 + gy * 13) % 5 === 0) ctx.fillRect(gx, gy, 1, 1);
      }
    }

    // Render receipt lines
    let y = 8;
    for (const line of lines) {
      if (line.kind === 'center') {
        ctx.font = line.font ?? monoFont;
        ctx.fillStyle = line.color ?? '#1F1F1D';
        ctx.textAlign = 'center';
        ctx.fillText(line.text, width / 2, y + line.h - 4);
      } else if (line.kind === 'kv') {
        ctx.font = line.bold ? boldMonoFont : monoFont;
        ctx.fillStyle = line.color ?? '#1F1F1D';
        ctx.textAlign = 'left';
        ctx.fillText(line.left, padX, y + line.h - 4);
        ctx.textAlign = 'right';
        ctx.fillText(line.right, width - padX, y + line.h - 4);
      } else if (line.kind === 'total') {
        ctx.font = totalFont;
        ctx.fillStyle = '#1F1F1D';
        ctx.textAlign = 'left';
        ctx.fillText(line.left, padX, y + line.h - 6);
        ctx.textAlign = 'right';
        ctx.fillText(line.right, width - padX, y + line.h - 6);
      } else if (line.kind === 'divider') {
        ctx.strokeStyle = '#C9C4B8';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padX, y + line.h / 2);
        ctx.lineTo(width - padX, y + line.h / 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (line.kind === 'barcode') {
        ctx.fillStyle = '#1F1F1D';
        const offsetX = (width - 222) / 2;
        for (const bar of barcodeBars) {
          ctx.fillRect(offsetX + bar.x, y + 6, bar.w, 34);
        }
      }
      y += line.h;
    }

    // Draw subtle retro tilted ink stamp
    ctx.save();
    ctx.translate(width - 74, 88);
    ctx.rotate(-0.14);
    ctx.strokeStyle = 'rgba(31, 31, 29, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-38, -12, 76, 24);
    ctx.font = '700 11px ui-monospace, SFMono-Regular, "PingFang SC", monospace';
    ctx.fillStyle = 'rgba(31, 31, 29, 0.55)';
    ctx.textAlign = 'center';
    ctx.fillText(stampText, 0, 4);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `bookisle-receipt-${serial}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    pushToast(t.receipt.savedImage, 'jade');
  };

  return (
    <Dialog open={Boolean(tx)} onOpenChange={(o) => !o && close()}>
      <DialogContent size="md" className="max-w-[440px] overflow-hidden" data-testid="receipt-printer-modal">
        <DialogHeader title={t.receipt.title} onClose={close} />

        {/* Skeuomorphic Thermal Printer Stage */}
        <div className="flex-1 overflow-y-auto bg-well px-4 pb-5 pt-4">
          {/* Anodized Dark Metallic Printer Housing (z-10 sits cleanly over the emerging flat paper edge) */}
          <div
            className="relative z-10 mx-auto max-w-[360px] rounded-[12px] p-3 pb-2.5"
            style={{
              background: 'linear-gradient(180deg, #323236 0%, #232326 52%, #18181A 100%)',
              boxShadow:
                'inset 0 1px 0 rgba(255,255,255,0.14), inset 0 -1px 0 rgba(0,0,0,0.6), 0 8px 20px -6px rgba(0,0,0,0.35)',
            }}
            data-testid="printer-housing"
          >
            {/* Top embossed nameplate + status LED */}
            <div className="mb-2.5 flex items-center justify-between px-1">
              <span className="font-mono text-xs font-semibold tracking-[0.12em] text-[#B8B8BE]">
                BOOKISLE POS-80
              </span>
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    'h-2 w-2 rounded-full transition-colors duration-300',
                    feeding ? 'receipt-led-feeding bg-[#F59E0B]' : 'bg-[#22C55E]',
                  )}
                  style={
                    !feeding
                      ? { boxShadow: '0 0 6px 1px rgba(34, 197, 94, 0.55)' }
                      : undefined
                  }
                  data-testid="printer-status-led"
                />
                <span className="font-mono text-xs text-[#9C9CA4]">
                  {feeding ? t.receipt.feeding : t.receipt.ready}
                </span>
              </div>
            </div>

            {/* Recessed Dark Paper Exit Slot + Metallic Tear Bar Lip */}
            <div
              className="relative h-3.5 rounded-[5px] px-2"
              style={{
                background: 'linear-gradient(180deg, #070708 0%, #111113 100%)',
                boxShadow:
                  'inset 0 2px 5px rgba(0,0,0,0.9), 0 1px 0 rgba(255,255,255,0.08)',
              }}
            >
              <div
                className="absolute inset-x-2 bottom-0 h-[1.5px] opacity-35"
                style={{
                  background: 'linear-gradient(90deg, transparent, #D4D4D8, transparent)',
                }}
              />
            </div>
          </div>

          {/* Paper Extrusion Viewport (flat top edge tucked cleanly behind the metal exit slot lip) */}
          <div className="relative z-0 mx-auto -mt-2.5 max-w-[332px] overflow-hidden">
            <div
              key={`${tx.id}-${feedKey}`}
              className="receipt-feed-stepped receipt-printable relative"
              style={{
                filter: 'drop-shadow(0 10px 18px rgba(0, 0, 0, 0.14))',
              }}
              data-testid="receipt-paper"
            >
              {/* Warm vintage thermal paper body emerging cleanly from recessed slot */}
              <div
                className="relative px-5 pb-4 pt-5 font-mono text-[#1F1F1D]"
                style={{
                  backgroundColor: '#FAF8F2',
                  backgroundImage:
                    'linear-gradient(180deg, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0.04) 14px, transparent 34px), radial-gradient(rgba(31,31,29,0.035) 0.5px, transparent 0.5px)',
                  backgroundSize: '100% 100%, 6px 6px',
                }}
              >
                {/* Retro Tilted Ink Stamp */}
                <div
                  className="pointer-events-none absolute right-4 top-12 select-none rounded-[3px] border border-[#1F1F1D]/45 px-2 py-0.5 text-xs font-semibold tracking-wider text-[#1F1F1D]/55"
                  style={{ transform: 'rotate(-8deg)' }}
                >
                  {stampText}
                </div>

                {/* Centered Store / Ledger Header */}
                <div className="space-y-0.5 text-center">
                  <div className="text-base font-semibold tracking-[0.14em] text-[#1F1F1D]">
                    簿屿 BOOKISLE
                  </div>
                  <div className="text-xs text-[#5A5852]">
                    {activeLedger?.name ?? t.brand.name}
                  </div>
                  <div className="money-num text-xs text-[#6E6B63]">
                    {t.receipt.serial} #{serial}
                  </div>
                </div>

                <div className="my-3 border-t border-dashed border-[#C9C4B8]" />

                {/* Metadata rows */}
                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#6E6B63]">{t.common.date}</span>
                    <span className="money-num text-[#1F1F1D]">
                      {formatShortDate(tx.occurredAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#6E6B63]">{t.common.type}</span>
                    <span className="text-[#1F1F1D]">{t.tx.types[tx.type]}</span>
                  </div>
                  {isTransfer ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#6E6B63]">{t.tx.account}</span>
                      <span className="truncate text-right text-[#1F1F1D]">
                        {accName(tx.fromAccountId ?? tx.accountId)} -&gt; {accName(tx.toAccountId)}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#6E6B63]">{t.tx.category}</span>
                        <span className="text-[#1F1F1D]">{catName}</span>
                      </div>
                      {tx.accountId && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6E6B63]">{t.tx.account}</span>
                          <span className="text-[#1F1F1D]">{accName(tx.accountId)}</span>
                        </div>
                      )}
                    </>
                  )}
                  {tx.note && (
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-[#6E6B63]">{t.common.note}</span>
                      <span className="break-words text-right text-[#1F1F1D]">{tx.note}</span>
                    </div>
                  )}
                  {txTagNames.length > 0 && (
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-[#6E6B63]">{t.tx.tags}</span>
                      <span className="text-right text-[#1F1F1D]">
                        {txTagNames.map((n) => `#${n}`).join(' ')}
                      </span>
                    </div>
                  )}
                  {tx.reimbursementStatus !== 'none' && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#6E6B63]">{t.tx.batchReimbursement}</span>
                      <span className="text-[#1F1F1D]">
                        {t.tx.reimbursementStatus[tx.reimbursementStatus]}
                      </span>
                    </div>
                  )}
                </div>

                <div className="my-3 border-t border-dashed border-[#C9C4B8]" />

                {/* Bold Retro TOTAL Row */}
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-base font-semibold tracking-wider text-[#1F1F1D]">
                    {t.receipt.total}
                  </span>
                  <span className="money-num text-title font-semibold text-[#1F1F1D]">
                    {amountDisplay}
                  </span>
                </div>

                {/* AA Split Itemized Breakdown */}
                {split && (
                  <>
                    <div className="my-3 border-t border-dashed border-[#C9C4B8]" />

                    {/* Payers */}
                    <div className="space-y-1 text-xs">
                      <div className="font-semibold text-[#1F1F1D]">{t.receipt.payersTitle}</div>
                      {split.payers.map((p) => (
                        <div key={p.memberId} className="flex items-center justify-between pl-2">
                          <span className="text-[#45433E]">{memberName(p.memberId)}</span>
                          <span className="money-num text-[#1F1F1D]">
                            {formatMoney(p.amountCents)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Participants */}
                    <div className="mt-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between font-semibold text-[#1F1F1D]">
                        <span>{t.receipt.sharesTitle}</span>
                        <span className="font-normal text-[#6E6B63]">
                          {t.split.modes[split.mode]}
                        </span>
                      </div>
                      {split.participants.map((p) => (
                        <div key={p.memberId} className="flex items-center justify-between pl-2">
                          <span className="text-[#45433E]">
                            {memberName(p.memberId)}
                            {p.remainderCents > 0 && (
                              <span className="ml-1 text-[#8A5A12]">
                                (+{formatMoney(p.remainderCents)})
                              </span>
                            )}
                          </span>
                          <span className="money-num text-[#1F1F1D]">
                            {formatMoney(p.amountCents)}
                          </span>
                        </div>
                      ))}
                      {split.remainderCents > 0 && split.remainderRecipients.length > 0 && (
                        <div className="pt-1 text-xs text-[#8A5A12]">
                          {t.receipt.remainderLine}: {formatMoney(split.remainderCents)} -&gt;{' '}
                          {split.remainderRecipients.map(memberName).join(', ')}
                        </div>
                      )}
                    </div>

                    {/* Net Deltas */}
                    <div className="mt-2.5 space-y-1 text-xs">
                      <div className="font-semibold text-[#1F1F1D]">{t.receipt.deltasTitle}</div>
                      {split.deltas.map((d) => (
                        <div key={d.memberId} className="flex items-center justify-between pl-2">
                          <span className="text-[#45433E]">{memberName(d.memberId)}</span>
                          <span
                            className={cn(
                              'money-num font-medium',
                              d.deltaCents > 0
                                ? 'text-[#186A4D]'
                                : d.deltaCents < 0
                                  ? 'text-[#9E2A3B]'
                                  : 'text-[#6E6B63]',
                            )}
                          >
                            {d.deltaCents > 0
                              ? formatMoney(d.deltaCents, { showSign: true })
                              : formatMoney(d.deltaCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <div className="my-3 border-t border-dashed border-[#C9C4B8]" />

                {/* Deterministic SVG Barcode */}
                <div className="flex flex-col items-center gap-1 pt-0.5">
                  <svg
                    viewBox="0 0 222 36"
                    className="h-9 w-[222px] max-w-full"
                    aria-label={serial}
                  >
                    {barcodeBars.map((bar, idx) => (
                      <rect
                        key={idx}
                        x={bar.x}
                        y={0}
                        width={bar.w}
                        height={36}
                        fill="#1F1F1D"
                      />
                    ))}
                  </svg>
                  <span className="money-num text-xs tracking-[0.16em] text-[#6E6B63]">
                    {serial}
                  </span>
                </div>
              </div>

              {/* Bottom serrated torn edge */}
              <SerratedEdge flip />
            </div>
          </div>
        </div>

        {/* Bottom Printer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-gray-6 bg-rail px-4 py-2.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleReprint}
            data-testid="receipt-reprint-btn"
          >
            <RotateCw className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t.receipt.reprint}</span>
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSavePng}
              data-testid="receipt-save-png-btn"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t.receipt.saveImage}</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => window.print()}
              data-testid="receipt-print-btn"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t.receipt.print}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
