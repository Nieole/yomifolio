/**
 * 管理员「自定义系列书序」调序弹窗：
 * 始终以服务端当前规范书序为初始列表，支持按分卷（或独立区）切换、原生拖拽、
 * 上移/下移/置顶/置底按钮、输入目标位次直达、按自动规则重置与显式保存/取消。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  CornerDownLeft,
  GripVertical,
  ListOrdered,
  RotateCcw,
} from 'lucide-react';
import type { BookView } from '../../api/generated';
import { ModalShell } from '../../components/ui/ModalShell';
import { useI18n } from '../../i18n/LocaleProvider';
import { isImeComposing } from '../../utils/keyboard';

export interface SeriesManualBookOrderScope {
  /** 分卷名；空串表示独立区。 */
  volume: string;
  /** 分区展示名。 */
  label: string;
  /** 服务端规范顺序下的书籍列表（不受本地浏览排序影响）。 */
  books: BookView[];
}

export interface SeriesManualBookOrderModalProps {
  open: boolean;
  scopes: SeriesManualBookOrderScope[];
  /** 当前所在单卷视图的卷名；省略或未命中时默认选中首个可用分区。 */
  initialVolume?: string | null;
  busy?: boolean;
  onClose: () => void;
  onSave: (volume: string, bookIds: number[]) => Promise<boolean>;
  onReset: (volume: string | null) => Promise<boolean>;
}

function moveItem<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || fromIndex >= list.length) {
    return [...list];
  }
  const clampedTarget = Math.max(0, Math.min(list.length - 1, toIndex));
  if (fromIndex === clampedTarget) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clampedTarget, 0, moved);
  return next;
}

function bookDisplayName(book: BookView): string {
  const title = book.title?.trim();
  return title ? title : book.name;
}

export function SeriesManualBookOrderModal({
  open,
  scopes,
  initialVolume,
  busy = false,
  onClose,
  onSave,
  onReset,
}: SeriesManualBookOrderModalProps) {
  const { t } = useI18n();
  const [selectedVolume, setSelectedVolume] = useState<string>('');
  const [draftIds, setDraftIds] = useState<number[] | null>(null);
  const [jumpInputs, setJumpInputs] = useState<Record<number, string>>({});
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const wasOpenRef = useRef(false);

  // 每次弹窗从未打开切到打开时，初始化默认分卷并清空草稿，确保始终读取最新服务端规范序。
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const matched =
        initialVolume != null && scopes.some((scope) => scope.volume === initialVolume)
          ? initialVolume
          : (scopes[0]?.volume ?? '');
      setSelectedVolume(matched);
      setDraftIds(null);
      setJumpInputs({});
      setDragIndex(null);
      setDragOverIndex(null);
    }
    wasOpenRef.current = open;
  }, [open, initialVolume, scopes]);

  const activeScope = useMemo(
    () => scopes.find((scope) => scope.volume === selectedVolume) ?? scopes[0] ?? null,
    [scopes, selectedVolume],
  );

  const orderedBooks = useMemo<BookView[]>(() => {
    if (!activeScope) return [];
    if (draftIds === null) return activeScope.books;
    const byId = new Map(activeScope.books.map((book) => [book.id, book]));
    const next: BookView[] = [];
    const seen = new Set<number>();
    for (const id of draftIds) {
      const book = byId.get(id);
      if (book) {
        next.push(book);
        seen.add(id);
      }
    }
    for (const book of activeScope.books) {
      if (!seen.has(book.id)) next.push(book);
    }
    return next;
  }, [activeScope, draftIds]);

  const hasUnsavedChanges = useMemo(() => {
    if (!activeScope || draftIds === null) return false;
    if (orderedBooks.length !== activeScope.books.length) return true;
    return orderedBooks.some((book, index) => book.id !== activeScope.books[index]?.id);
  }, [activeScope, draftIds, orderedBooks]);

  const applyMove = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (busy) return;
      const currentIds = orderedBooks.map((book) => book.id);
      const nextIds = moveItem(currentIds, fromIndex, toIndex);
      setDraftIds(nextIds);
    },
    [busy, orderedBooks],
  );

  const handleScopeChange = useCallback((nextVolume: string) => {
    setSelectedVolume(nextVolume);
    setDraftIds(null);
    setJumpInputs({});
    setDragIndex(null);
    setDragOverIndex(null);
  }, []);

  const handleJumpCommit = useCallback(
    (bookId: number, fromIndex: number) => {
      const raw = (jumpInputs[bookId] ?? '').trim();
      if (!raw) return;
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isFinite(parsed)) return;
      const targetIndex = Math.max(0, Math.min(orderedBooks.length - 1, parsed - 1));
      applyMove(fromIndex, targetIndex);
      setJumpInputs((prev) => {
        const next = { ...prev };
        delete next[bookId];
        return next;
      });
    },
    [applyMove, jumpInputs, orderedBooks.length],
  );

  const handleSave = useCallback(async () => {
    if (!activeScope || orderedBooks.length === 0 || busy) return;
    const ok = await onSave(
      activeScope.volume,
      orderedBooks.map((book) => book.id),
    );
    if (ok) {
      setDraftIds(null);
      setJumpInputs({});
      onClose();
    }
  }, [activeScope, busy, onClose, onSave, orderedBooks]);

  const handleReset = useCallback(async () => {
    if (!activeScope || busy) return;
    const ok = await onReset(null);
    if (ok) {
      setDraftIds(null);
      setJumpInputs({});
    }
  }, [activeScope, busy, onReset]);

  const headerContent =
    scopes.length > 1 && activeScope ? (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-xs text-gray-300">
          <span className="font-medium text-gray-400">{t('series.bookOrder.modal.scopeLabel')}</span>
          <select
            aria-label={t('series.bookOrder.modal.scopeLabel')}
            value={activeScope.volume}
            disabled={busy}
            onChange={(event) => handleScopeChange(event.target.value)}
            className="h-8 rounded-lg border border-white/10 bg-black/50 px-2.5 text-xs font-medium text-gray-100 focus:border-komgaPrimary focus:outline-none disabled:opacity-50"
          >
            {scopes.map((scope) => (
              <option key={scope.volume || '__standalone__'} value={scope.volume} className="bg-gray-900 text-gray-100">
                {t('series.bookOrder.modal.scopeOption', { name: scope.label, count: scope.books.length })}
              </option>
            ))}
          </select>
        </label>
        {hasUnsavedChanges && (
          <span className="text-xs text-amber-300">{t('series.bookOrder.modal.unsavedHint')}</span>
        )}
      </div>
    ) : hasUnsavedChanges ? (
      <div className="text-xs text-amber-300">{t('series.bookOrder.modal.unsavedHint')}</div>
    ) : null;

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button
        type="button"
        disabled={busy || !activeScope || orderedBooks.length === 0}
        onClick={() => void handleReset()}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-gray-200 transition-colors hover:border-white/20 hover:bg-white/10 hover:text-white disabled:opacity-50"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span>{t('series.bookOrder.modal.resetAuto')}</span>
      </button>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="inline-flex h-9 items-center rounded-xl border border-gray-700/80 bg-gray-900/70 px-4 text-xs font-medium text-gray-300 transition-colors hover:border-gray-600 hover:bg-gray-800 hover:text-white disabled:opacity-50"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={busy || !activeScope || orderedBooks.length === 0}
          onClick={() => void handleSave()}
          className="inline-flex h-9 items-center rounded-xl bg-komgaPrimary px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy ? t('series.bookOrder.modal.saving') : t('common.save')}
        </button>
      </div>
    </div>
  );

  return (
    <ModalShell
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('series.bookOrder.modal.title')}
      description={t('series.bookOrder.modal.description')}
      icon={<ListOrdered className="h-5 w-5" />}
      headerContent={headerContent}
      footer={footer}
      size="standard"
      bodyClassName="py-4 sm:py-4"
    >
      {orderedBooks.length === 0 ? (
        <div className="py-12 text-center text-sm text-gray-400">{t('series.bookOrder.modal.empty')}</div>
      ) : (
        <ol className="space-y-1.5">
          {orderedBooks.map((book, index) => {
            const displayName = bookDisplayName(book);
            const isFirst = index === 0;
            const isLast = index === orderedBooks.length - 1;
            const isDragging = dragIndex === index;
            const isDragTarget = dragOverIndex === index && dragIndex !== null && dragIndex !== index;
            const jumpDraft = jumpInputs[book.id] ?? '';

            return (
              <li
                key={book.id}
                data-testid="manual-order-row"
                draggable={!busy}
                onDragStart={(event) => {
                  if (busy) return;
                  const targetEl = event.target instanceof Element ? event.target : null;
                  if (targetEl?.closest('input, button, select, textarea')) {
                    event.preventDefault();
                    return;
                  }
                  setDragIndex(index);
                  setDragOverIndex(index);
                  if (event.dataTransfer) {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(book.id));
                  }
                }}
                onDragOver={(event) => {
                  if (busy || dragIndex === null) return;
                  event.preventDefault();
                  if (dragOverIndex !== index) setDragOverIndex(index);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (busy || dragIndex === null) return;
                  applyMove(dragIndex, index);
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors ${
                  isDragTarget
                    ? 'border-komgaPrimary bg-komgaPrimary/15'
                    : 'border-white/8 bg-black/30 hover:border-white/15'
                } ${isDragging ? 'opacity-50' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className="shrink-0 cursor-grab text-gray-500 active:cursor-grabbing"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
                <span className="w-9 shrink-0 text-right font-mono text-[11px] font-semibold text-gray-400 tabular-nums">
                  {index + 1}
                </span>
                <span
                  data-testid="manual-order-title"
                  title={displayName}
                  className="min-w-0 flex-1 truncate font-medium text-gray-100"
                >
                  {displayName}
                </span>

                <div className="flex shrink-0 items-center gap-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    disabled={busy}
                    value={jumpDraft}
                    placeholder={String(index + 1)}
                    aria-label={t('series.bookOrder.modal.jumpInput', { title: displayName })}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/[^\d]/g, '');
                      setJumpInputs((prev) => ({ ...prev, [book.id]: digits }));
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !isImeComposing(event)) {
                        event.preventDefault();
                        handleJumpCommit(book.id, index);
                      }
                    }}
                    className="h-7 w-12 rounded-md border border-white/10 bg-black/50 px-1.5 text-center font-mono text-[11px] text-gray-100 placeholder:text-gray-500 focus:border-komgaPrimary focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={busy || !jumpDraft.trim()}
                    aria-label={t('series.bookOrder.modal.jumpApply', { title: displayName })}
                    onClick={() => handleJumpCommit(book.id, index)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-white/5 text-gray-300 transition-colors hover:border-komgaPrimary/60 hover:text-komgaPrimary disabled:opacity-35"
                  >
                    <CornerDownLeft className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-0.5 border-l border-white/10 pl-1.5">
                  <button
                    type="button"
                    disabled={busy || isFirst}
                    aria-label={t('series.bookOrder.modal.moveTop', { title: displayName })}
                    onClick={() => applyMove(index, 0)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ChevronsUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || isFirst}
                    aria-label={t('series.bookOrder.modal.moveUp', { title: displayName })}
                    onClick={() => applyMove(index, index - 1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || isLast}
                    aria-label={t('series.bookOrder.modal.moveDown', { title: displayName })}
                    onClick={() => applyMove(index, index + 1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || isLast}
                    aria-label={t('series.bookOrder.modal.moveBottom', { title: displayName })}
                    onClick={() => applyMove(index, orderedBooks.length - 1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ChevronsDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </ModalShell>
  );
}
