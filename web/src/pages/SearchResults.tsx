import { useEffect, useState } from 'react';
import { Link, useLocation, useOutletContext, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Search } from 'lucide-react';
import { hitDestination, isSeriesHit, useSearchBatches } from '../components/layout/useGlobalSearch';
import type { LayoutOutletContext } from '../components/layout/types';
import { useBrowseBack, useBrowseEntry } from '../session/BrowseHistoryProvider';
import { useI18n } from '../i18n/LocaleProvider';

const categories = [
  ['all', 'searchModal.mixed'], ['series', 'searchModal.type.series'],
  ['book', 'searchModal.type.book'], ['author', 'searchModal.authors'],
] as const;

export default function SearchResults() {
  const { key } = useLocation();
  return <Results key={key} />;
}

function Results() {
  const { t } = useI18n();
  const { libraries } = useOutletContext<LayoutOutletContext>();
  const names = new Map(libraries.map(lib => [lib.id, lib.name]));
  const entry = useBrowseEntry();
  const back = useBrowseBack('/libraries');
  const [params, setParams] = useSearchParams();
  const query = params.get('q')?.trim() ?? '';
  const target = categories.find(([id]) => id === params.get('target'))?.[0] ?? 'all';
  const [draft, setDraft] = useState(query);
  const [session, setSession] = useState(() => ({
    query, target, immediate: true, open: true, restore: { batches: entry?.searchBatches ?? 1 },
  }));
  const { searchStatus, searchResults, appendStatus, hasMore, loadMore, batches } = useSearchBatches(session);
  useEffect(() => {
    if (entry && batches) entry.searchBatches = batches;
  }, [entry, batches]);
  const restart = () => setSession({ ...session, restore: { batches: 1 } });
  const invalid = appendStatus === 'invalid';
  const button = 'rounded-lg bg-komgaPrimary px-4 py-2 text-white disabled:opacity-50';
  return (
    <section className="mx-auto max-w-4xl space-y-5 p-4 sm:p-8">
      <button className="flex items-center text-sm text-gray-400 hover:text-white" onClick={back}>
        <ChevronLeft size={18} />{t('common.back')}
      </button>
      <h1 className="text-2xl font-bold">{t('searchModal.heading')}</h1>
      <form className="flex gap-2" onSubmit={event => {
        event.preventDefault();
        if (draft.trim()) setParams({ q: draft.trim(), target });
      }}>
        <input data-page-search type="search" value={draft} onChange={e => setDraft(e.target.value)}
          aria-label={t('common.search')} placeholder={t('searchModal.placeholder')}
          className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2" />
        <button className={button} disabled={!draft.trim()}><Search className="inline" size={16} /> {t('common.search')}</button>
      </form>
      <div className="flex flex-wrap gap-2">
        {categories.map(([id, label]) => (
          <button key={id} aria-pressed={target === id}
            className={target === id ? button : 'rounded-lg bg-gray-800 px-4 py-2 text-gray-300 hover:text-white'}
            onClick={() => setParams({ q: draft.trim(), target: id })}>{t(label)}</button>
        ))}
      </div>
      <p role="status" className="text-sm text-gray-400">
        {searchStatus === 'success' ? searchResults.length
          ? t('searchModal.loaded', { count: searchResults.length }) + ' · ' + t(hasMore ? 'searchModal.more' : 'searchModal.end')
          : t('searchModal.empty') + ' ' + t('searchModal.change')
          : searchStatus === 'idle' ? t('searchModal.placeholder') : searchStatus === 'error' ? null : t('searchModal.loading')}
      </p>
      {searchStatus === 'error' && <>
        <p role="alert">{t('searchModal.error')}</p>
        <button className={button} onClick={restart}>{t('searchModal.retry')}</button>
      </>}
      <ul className="divide-y divide-gray-800">
        {searchResults.map(hit => {
          const fields = hit.fields;
          const author = fields?.type === 'author';
          const series = isSeriesHit(hit);
          return (
            <li key={hit.id}>
              <Link to={hitDestination(hit)} className="flex items-center gap-4 rounded-lg p-3 hover:bg-gray-800">
                <span className="shrink-0 text-sm text-komgaPrimary">{t(author ? 'searchModal.authors' : series ? 'searchModal.type.series' : 'searchModal.type.book')}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <strong>{fields?.title || hit.id}</strong>
                  {!author && <span className="block text-sm text-gray-400">
                    {[!series && fields?.series_name, names.get(fields?.library_id ?? 0), '#' + hit.id.slice(2)].filter(Boolean).join(' · ')}
                  </span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {(invalid || appendStatus === 'error') && <p role="alert">{t(invalid ? 'searchModal.cursorInvalid' : 'searchModal.appendError')}</p>}
      {hasMore && <button className={button} disabled={appendStatus === 'loading'} onClick={invalid ? restart : loadMore}>
        {t(invalid ? 'searchModal.restart' : appendStatus === 'loading' ? 'searchModal.loadingMore' : appendStatus === 'error' ? 'searchModal.retryMore' : 'searchModal.loadMore')}
      </button>}
    </section>
  );
}
