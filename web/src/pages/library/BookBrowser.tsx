import { useBrowseBack } from '../../session/BrowseHistoryProvider';
import { STATS_REFRESH } from '../../session/refreshScopes';
import { LibraryPagination } from './LibraryPagination';
import { MangaScope } from './MangaScope';
import { usePageKeys } from '../../hooks/usePageKeys';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { BookCataloguePage } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';

export function BookBrowser({ libId }: { libId: string }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const metric = params.get('metric');
  const year = Number(params.get('year'));
  const month = Number(params.get('month'));
  const period = metric === 'touched' || metric === 'completed';
  const back = useBrowseBack(period ? `/stats?year=${year}&month=${month}` : '/');
  const q = params.get('q') ?? '';
  const [keyword, setKeyword] = useState(q);
  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(q), 300);
    return () => window.clearTimeout(timer);
  }, [q]);
  const desc = params.get('dir') === 'desc';
  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  const control = 'rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white';
  return (
    <div className="page-content py-6">
      {metric && <button onClick={back} className="min-h-11 mb-3 text-sky-300 hover:underline"><span aria-hidden="true">← </span>{t('common.back')}</button>}
      <h1 className="text-2xl sm:text-3xl font-bold text-white">{t('layout.sidebar.allManga')}</h1>
      {(metric === 'started' || metric === 'unread') && (
        <p className="mt-3 text-gray-300">{t(metric === 'started' ? 'dashboard.stats.read' : 'dashboard.stats.unread')}</p>
      )}
      {period && <p className="mt-3 text-gray-300">
        {t(metric === 'touched' ? 'stats.review.booksTouched' : 'stats.period.booksCompleted')}
        {' · '}{t('stats.review.year', { year })}{month ? ' · ' + t('stats.review.month', { month }) : ''}
      </p>}
      {metric && <Link className="inline-flex min-h-11 items-center text-sm text-sky-300 underline" replace to="/manga?view=books">{t('stats.clear')}</Link>}
      <div className="my-4 flex flex-wrap items-center gap-2">
        <MangaScope libraryId={libId} onLibraryChange={id => update('libraryId', id === '0' ? '' : id)} />
        <input data-page-search type="search" value={q} onChange={e => update('q', e.target.value)}
          aria-label={t('manga.search')} placeholder={t('manga.search')} className={control + ' min-w-0 grow'} />
        <button className={control} onClick={() => update('dir', desc ? '' : 'desc')}>
          {t(desc ? 'manga.desc' : 'manga.asc')}
        </button>
      </div>
      {keyword === q && <BookResults key={params.toString()} libId={libId} update={update} />}
    </div>
  );
}

function BookResults({ libId, update }: { libId: string; update: (key: string, value: string) => void }) {
  const [params] = useSearchParams();
  const page = Number(params.get('page') ?? 1);
  const limit = Number(params.get('size') ?? 30);
  const go = (value: number) => update('page', value === 1 ? '' : String(value));
  const { t } = useI18n();
  const [result, setResult] = useState<BookCataloguePage>();
  const pages = Math.ceil((result?.total ?? 0) / limit);
  usePageKeys(pages > 1 ? () => go(1) : undefined, pages > 1 ? () => go(pages) : undefined);
  const [error, setError] = useState('');
  const request = useLatestRequest({
    scope: libId,
    refresh: [{ libraryId: libId === '0' ? undefined : libId }, STATS_REFRESH],
    onRefresh: () => load(),
  });
  const load = useCallback(() => {
    void request.run(signal => sendJSON<BookCataloguePage>('GET', '/api/books/search', {
      query: {
        libraryId: libId, page, limit, q: params.get('q') ?? '', dir: params.get('dir') ?? 'asc',
        metric: params.get('metric'), year: params.get('year'), month: params.get('month'),
      }, signal,
    }), {
      onSuccess: data => { setResult(data); setError(''); },
      onError: err => setError(getApiErrorMessage(err, t('manga.booksFailed'))),
    });
  }, [libId, limit, page, params, request, t]);
  useEffect(load, [load]);

  if (error) return <div role="alert">{error} <button onClick={load}>{t('common.retry')}</button></div>;
  if (!result) return <p role="status">{t('common.loading')}</p>;
  return (
    <>
      <p className="my-4 text-sm text-gray-400">{t('dashboard.stats.booksReadValue', { count: result.total })}</p>
      {!result.items.length && <div className="py-16 text-center text-gray-400">
        <p role="status">{t('manga.none')}</p>
        {page > 1 && <button className="text-komgaPrimary" onClick={() => go(1)}>{t('navigation.firstPage')}</button>}
      </div>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {result.items.map(book => (
          <article key={book.id} className="min-w-0 [overflow-wrap:anywhere]">
            <Link to={`/reader/${book.id}`} className="block font-semibold text-white hover:text-komgaPrimary">
              <img loading="lazy" alt="" src={`/api/covers/${book.id}`}
                className="mb-2 aspect-2/3 w-full rounded-xl bg-gray-900 object-cover" />
              {book.title.trim() || book.name}
              {book.title.trim() && book.title !== book.name && <span className="block text-xs text-gray-400">{book.name}</span>}
            </Link>
            <Link to={`/series/${book.series_id}`} className="mt-2 inline-block text-sm text-komgaPrimary hover:underline">{book.series_name}</Link>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-gray-400">
              {book.volume && <span>{book.volume}</span>}
              <span>{book.library_name}</span>
            </div>
          </article>
        ))}
      </div>
      {result.items.length > 0 && <LibraryPagination books paginationMode="paged" totalSeries={result.total}
        page={page} pageSize={limit} onChangePage={go} onChangePageSize={value => update('size', String(value))} />}
    </>
  );
}
