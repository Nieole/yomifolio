/**
 * 待人工页：所有需要所有者亲自看的系列——agent 的识别类上报、待复核的系列和非识别类备注，
 * 可按上报分类筛选、分页。每张卡自己处理决定，这一层只管取列表与计数。
 */

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import type { AwaitingPage } from '../../api/generated';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { usePageKeys } from '../../hooks/usePageKeys';
import { useI18n } from '../../i18n/LocaleProvider';
import { PendingSeriesCard } from './PendingSeriesCard';
import { categoryLabel } from './labels';

const PAGE_SIZE = 20;

interface IdentificationPendingProps {
  libraryId?: string;
  // 某个系列的决定落下之后调用，让外层刷新计数。
  onChange?: () => void;
}

export default function IdentificationPending({ libraryId, onChange }: IdentificationPendingProps) {
  const { t } = useI18n();
  const [category, setCategory] = useState('');
  const [offset, setOffset] = useState(0);
  const latest = useLatestRequest({ scope: [libraryId, category, offset] });
  const countsRequest = useLatestRequest({ scope: [libraryId] });
  const [page, setPage] = useState<AwaitingPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 筛选条上的计数取整张列表，不随所选分类变；每次决定落下之后重取。
  const [counts, setCounts] = useState<AwaitingPage | null>(null);

  const canPage = !loading && !error && page && page.total > PAGE_SIZE;
  usePageKeys(
    canPage ? () => setOffset(0) : undefined,
    canPage ? () => setOffset(Math.floor((page.total - 1) / PAGE_SIZE) * PAGE_SIZE) : undefined,
  );

  const load = useCallback(() => {
    if (!latest.isCurrent()) return;
    setLoading(true);
    void latest.run((signal) => sendJSON<AwaitingPage>('GET', '/api/identification/pending', {
      query: { library_id: libraryId, offset, limit: PAGE_SIZE, category: category || undefined },
      signal,
    }), {
      onSuccess: (data) => {
        if (offset > 0 && offset >= data.total) {
          setOffset(Math.max(0, Math.floor((data.total - 1) / PAGE_SIZE) * PAGE_SIZE));
          return;
        }
        setPage(data);
        setError(null);
      },
      onError: (err) => setError(getApiErrorMessage(err, t('identification.pending.loadFailed'))),
      onSettled: () => setLoading(false),
    });
  }, [libraryId, category, offset, latest, t]);

  useEffect(() => {
    load();
  }, [load]);

  // 取不到计数时保留上一次的。
  const refreshCounts = useCallback(() => {
    void countsRequest.run(
      (signal) => sendJSON<AwaitingPage>('GET', '/api/identification/pending', { query: { library_id: libraryId, limit: 0 }, signal }),
      { onSuccess: setCounts },
    );
  }, [libraryId, countsRequest]);

  useEffect(() => {
    refreshCounts();
  }, [refreshCounts]);

  const changed = useCallback(() => {
    load();
    refreshCounts();
    onChange?.();
  }, [load, refreshCounts, onChange]);

  const choose = (next: string) => {
    setCategory(next);
    setOffset(0);
  };

  const chip = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
      active ? 'border-komgaPrimary/60 bg-komgaPrimary/15 text-white' : 'border-white/10 bg-white/5 text-gray-300 hover:bg-white/10'
    }`;

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-400">{t('identification.pending.intro')}</p>

      {counts && (counts.categories.length > 0 || category !== '') && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(category === '')} onClick={() => choose('')}>
            {t('identification.pending.filter.all')}
            <span className="text-gray-400">{counts.total}</span>
          </button>
          {counts.categories.map((c) => (
            <button key={c.category} type="button" className={chip(category === c.category)} onClick={() => choose(c.category)}>
              {categoryLabel(t, c.category, c.class)}
              <span className="text-gray-400">{c.series}</span>
            </button>
          ))}
        </div>
      )}

      {error && <p className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}

      {loading && !page ? (
        <div className="flex min-h-[30vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-komgaPrimary" />
        </div>
      ) : page && page.items.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-500">{t(category ? 'identification.pending.emptyFiltered' : 'identification.pending.empty')}</p>
      ) : (
        page && (
          <>
            <div className="space-y-4">
              {page.items.map((item) => (
                <PendingSeriesCard key={`${item.series_id}:${offset}:${category}`} item={item} onChange={changed} />
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-gray-400">
              <span>{t('identification.pending.range', { from: offset + 1, to: offset + page.items.length, total: page.total })}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={offset === 0 || loading}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-gray-200 hover:bg-white/10 disabled:opacity-40"
                >
                  {t('identification.pending.previous')}
                </button>
                <button
                  type="button"
                  disabled={!page.next_offset || loading}
                  onClick={() => page.next_offset && setOffset(page.next_offset)}
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-gray-200 hover:bg-white/10 disabled:opacity-40"
                >
                  {t('identification.pending.next')}
                </button>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
