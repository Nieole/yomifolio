import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, History } from 'lucide-react';
import { sendJSON, getApiErrorMessage } from '../api/http';
import { usePageKeys } from '../hooks/usePageKeys';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import type { HistoryPage, HistoryRemoved } from '../api/generated';
import { useI18n } from '../i18n/LocaleProvider';
import { useBrowseEntry } from '../session/BrowseHistoryProvider';
import { STATS_REFRESH } from '../session/refreshScopes';
import { InsightNotice } from './insights/InsightNotice';
import { useInsightPanel } from './insights/useInsightPanel';
import { LibraryPagination } from './library/LibraryPagination';

const control = 'min-h-11 rounded-lg border border-gray-700 bg-komgaSurface px-3 text-sm text-gray-200';
const link = 'inline-flex min-h-11 items-center text-sky-300 underline underline-offset-4 hover:text-white wrap-anywhere';

export default function ReadingHistory() {
  const { t, formatDateTime } = useI18n();
  const entry = useBrowseEntry();
  const [state, setState] = useState(entry?.readingHistory ?? { page: 1, limit: 20, q: '', status: '' });
  const { page, limit, q, status, expanded } = state;
  const top = useRef<HTMLHeadingElement>(null);
  const params = new URLSearchParams({ page: String(page), limit: String(limit), q, status });
  const panel = useInsightPanel<HistoryPage>(`/api/history?${params}`, { refresh: STATS_REFRESH });
  const result = panel.data;
  const request = panel.request;
  const [target, setTarget] = useState<{ id: number; label: string }>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  const lastPage = result && Math.max(1, Math.ceil(result.total / limit));
  useEffect(() => {
    if (lastPage && page > lastPage) {
      const next = { ...state, page: lastPage, expanded: undefined };
      if (entry) entry.readingHistory = next;
      setState(next);
    }
  }, [lastPage, page, entry, state]);
  function remove() {
    if (!target || saving) return;
    setSaving(true);
    void request.write(signal => sendJSON<HistoryRemoved>('DELETE', `/api/history/${target.id}`, { signal }), {
      invalidates: { areas: ['stats'] },
      onError: error => setFailed(getApiErrorMessage(error, t('history.removeFailed'))),
      onSettled: () => {
        setSaving(false);
        setTarget(undefined);
      },
    });
  }
  function update(next: typeof state) {
    setFailed('');
    if (entry) entry.readingHistory = next;
    setState(next);
  }
  function change(filters: Partial<typeof state>) {
    update({ ...state, expanded: undefined, page: 1, ...filters });
    if (filters.page || filters.limit) top.current?.scrollIntoView?.();
  }
  usePageKeys(lastPage && lastPage > 1 ? () => change({ page: 1 }) : undefined, lastPage && lastPage > 1 ? () => change({ page: lastPage }) : undefined);
  const clear = () => change({ q: '', status: '' });
  return (
    <section className="mx-auto max-w-4xl space-y-5 p-4 sm:p-8">
      <h1 ref={top} className="flex items-center gap-2 text-2xl font-bold text-white">
        <History className="size-6 text-komgaPrimary" />{t('history.title')}
      </h1>
      <div className="flex flex-wrap gap-2">
        <input data-page-search type="search" className={`${control} min-w-0 grow basis-64`} aria-label={t('history.search')}
          placeholder={t('history.search')} value={q} onChange={event => change({ q: event.target.value })} />
        <select className={control} aria-label={t('history.status')} value={status} onChange={event => change({ status: event.target.value })}>
          <option value="">{t('history.all')}</option>
          <option value="reading">{t('history.reading')}</option>
          <option value="completed">{t('history.completed')}</option>
        </select>
        {(q || status) && <button className={control} onClick={clear}>{t('common.clear')}</button>}
      </div>
      {failed && <p role="alert" className="text-red-300">{failed}</p>}
      <InsightNotice panel={panel} label={t('history.title')} />
      {result?.total === 0 && <div className="py-10 text-center text-gray-400">
        <p>{t(q || status ? 'history.none' : 'history.empty')}</p>
        <Link className={link} to="/manga">{t('layout.sidebar.allManga')}</Link>
      </div>}
      {result?.items.map(series => (
        <article key={series.id} className="rounded-xl border border-gray-800 bg-komgaSurface">
          <button className="flex w-full items-center gap-3 p-4 text-left hover:bg-white/5" aria-expanded={series.id === expanded}
            onClick={() => update({ ...state, expanded: expanded === series.id ? undefined : series.id })}>
            <span className="min-w-0 flex-1 wrap-anywhere">
              <strong className="block text-white">{series.name}</strong>
              <span className="text-sm text-gray-400">{series.library} · {formatDateTime(series.books[0].at)}</span>
            </span>
            <span className="text-sm text-gray-300">{t(series.completed ? 'history.completed' : 'history.reading')}</span>
            <ChevronDown className={`size-5 shrink-0 ${expanded === series.id ? 'rotate-180' : ''}`} />
          </button>
          {series.id === expanded && <ul className="divide-y divide-gray-800 border-t border-gray-800 px-4">
            {series.books.map(book => (
              <li key={book.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                <Link className={link} to={`/reader/${book.id}`}>{book.name}</Link>
                <div className="text-sm text-gray-400">
                  {book.read && <p>{t('history.read')} · {formatDateTime(book.read)}</p>}
                  {book.marked && <p>{t('history.marked')} · {formatDateTime(book.marked)}</p>}
                  {!book.read && !book.marked && <p>{t('history.unknown')} · {formatDateTime(book.at)}</p>}
                </div>
                <button className={control} aria-label={t('history.removeBook', { name: book.name })}
                  onClick={() => {
                    setFailed('');
                    setTarget({ id: book.id, label: [series.library, series.name, book.name].join(' / ') });
                  }}>
                  {t('common.remove')}
                </button>
              </li>
            ))}
          </ul>}
        </article>
      ))}
      {result && (result.total > limit || page > 1) && <LibraryPagination paginationMode="paged"
        totalSeries={result.total} page={page} pageSize={limit}
        onChangePage={page => change({ page })} onChangePageSize={limit => change({ limit })} />}
      <ConfirmDialog open={!!target} title={t('history.removeTitle')} tone="warning" loading={saving}
        description={t('history.removeScope')} confirmLabel={t('common.remove')}
        onClose={() => setTarget(undefined)} onConfirm={remove}>
        <p className="wrap-anywhere text-gray-200">{target?.label}</p>
      </ConfirmDialog>
    </section>
  );
}
