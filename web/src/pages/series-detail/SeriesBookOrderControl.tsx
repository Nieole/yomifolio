/**
 * 系列详情页内容区工具栏的管理员「书序设置」入口：
 * 仅对管理员展示，提供自动策略切换、非默认模式徽章以及预留的自定义调序菜单项。
 */

import { useCallback, useRef, useState } from 'react';
import { Check, ListOrdered, SlidersHorizontal } from 'lucide-react';
import type { SeriesBookSortMode } from '../../api/generated';
import { useAuth } from '../../auth/AuthProvider';
import { AnchoredPopover } from '../../components/ui/AnchoredPopover';
import { useI18n } from '../../i18n/LocaleProvider';

export interface SeriesBookOrderControlProps {
  mode: SeriesBookSortMode;
  busy?: boolean;
  onChangeMode: (mode: SeriesBookSortMode) => void;
  /** 预留给自定义调序弹窗（Ticket 06 接入）。 */
  onOpenManualReorder?: () => void;
}

const AUTO_MODES: readonly SeriesBookSortMode[] = ['auto', 'natural', 'modified_at'];

export function SeriesBookOrderControl({
  mode,
  busy = false,
  onChangeMode,
  onOpenManualReorder,
}: SeriesBookOrderControlProps) {
  const { isAdmin } = useAuth();
  const { t } = useI18n();
  const [menuAnchor, setMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuOpen = menuAnchor !== null;
  const closeMenu = useCallback(() => setMenuAnchor(null), []);

  if (!isAdmin) return null;

  const badgeLabel = mode !== 'auto' ? t(`series.bookOrder.badge.${mode}`) : null;

  return (
    <div className="flex items-center gap-1.5">
      {badgeLabel && (
        <span
          data-testid="series-book-order-badge"
          className="inline-flex h-8 items-center rounded-lg border border-komgaPrimary/30 bg-komgaPrimary/15 px-2.5 text-xs font-medium text-komgaPrimary shadow-inner"
        >
          {badgeLabel}
        </span>
      )}
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          disabled={busy}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuAnchor(menuOpen ? null : triggerRef.current)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 px-2.5 text-xs font-medium text-gray-200 transition-colors hover:border-white/20 hover:text-komgaPrimary disabled:opacity-50 shadow-inner"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{t('series.bookOrder.settings')}</span>
        </button>
        {menuAnchor && (
          <AnchoredPopover
            anchor={menuAnchor}
            label={t('series.bookOrder.settings')}
            onClose={closeMenu}
            className="w-48 rounded-xl border border-white/10 bg-komgaSurface shadow-2xl"
          >
            <div className="px-3 py-2 text-[11px] font-semibold text-gray-400 border-b border-white/5 bg-komgaSurface/50">
              {t('series.bookOrder.menuTitle')}
            </div>
            {AUTO_MODES.map((option) => {
              const active = mode === option;
              return (
                <button
                  key={option}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  onClick={() => {
                    closeMenu();
                    if (!active) onChangeMode(option);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors border-t border-white/5 first:border-t-0 ${
                    active
                      ? 'bg-komgaPrimary/15 text-komgaPrimary font-semibold'
                      : 'text-gray-200 hover:bg-komgaPrimary/15 hover:text-white'
                  }`}
                >
                  <span>{t(`series.bookOrder.mode.${option}`)}</span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
            <div className="border-t border-white/10">
              <button
                type="button"
                disabled={busy || !onOpenManualReorder}
                aria-pressed={mode === 'manual'}
                onClick={() => {
                  closeMenu();
                  onOpenManualReorder?.();
                }}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  mode === 'manual'
                    ? 'bg-komgaPrimary/15 text-komgaPrimary font-semibold'
                    : 'text-gray-200 hover:bg-komgaPrimary/15 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ListOrdered className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('series.bookOrder.customAction')}</span>
                </span>
                {mode === 'manual' && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            </div>
          </AnchoredPopover>
        )}
      </div>
    </div>
  );
}
