import { usePageKeys } from '../../hooks/usePageKeys';
import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { PersonalFavorite } from '../../components/PersonalFavorite';
import { BookOpen, Heart, Star } from 'lucide-react';
import type { SeriesPage } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { useBrowseEntry } from '../../session/BrowseHistoryProvider';
import type { LayoutOutletContext } from '../../components/layout/types';

export default function Favorites() {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-8">
      <h1 className="mb-4 text-2xl font-bold text-white">{t('favorites.title')}</h1>
      <FavoriteShelf personal />
    </div>
  );
}

export function FavoriteShelf({ personal = false }: { personal?: boolean }) {
  const pageKey = personal ? 'favoritesPage' : 'staffPicksPage';
  const { t } = useI18n();
  const entry = useBrowseEntry();
  const layout = useOutletContext<LayoutOutletContext | null>();
  const libraries = new Map(layout?.libraries.map(lib => [lib.id, lib.name]));
  const [page, setPage] = useState(entry?.[pageKey] ?? 1);
  const [result, setResult] = useState<SeriesPage>();
  const [reason, setReason] = useState('');
  const [failed, setFailed] = useState(false);
  const request = useLatestRequest({ scope: page, refresh: { area: 'catalog' }, onRefresh: () => load() });
  const load = useCallback(() => {
    setFailed(false);
    void request.run(signal => sendJSON<SeriesPage>('GET', '/api/series/search', {
      signal, query: { libraryId: 0, ...(personal ? { personalFavorites: true } : { staffPicks: true }), page, limit: 30, sortBy: 'name_asc' },
    }), {
      onSuccess: data => {
        if (!data.items.length && page > 1) setPage(1);
        else setResult(data);
      },
      onError: err => { setReason(getApiErrorMessage(err, '')); setFailed(true); },
    });
  }, [page, personal, request]);

  useEffect(() => {
    if (entry) entry[pageKey] = page;
    load();
  }, [entry, load, page, pageKey]);

  const pages = Math.ceil((result?.total ?? 0) / 30);
  usePageKeys(pages > 1 ? () => setPage(1) : undefined, pages > 1 ? () => setPage(pages) : undefined);

  if (failed) return (
    <div role="alert" className="lg:col-span-2 text-gray-300">
      {reason || t(personal ? 'favorites.loadFailed' : 'collections.picksFailed')}
      <button className="ml-3 text-komgaPrimary" onClick={load}>{t('common.retry')}</button>
    </div>
  );
  if (result?.page !== page) return <p role="status">{t('common.loading')}</p>;

  return (
    <section className="min-w-0 lg:col-span-2">
      <h2 className="flex items-center gap-2 text-sm text-gray-300">
        {personal ? <Heart className="size-5 fill-rose-400 text-rose-400" /> : <Star className="size-5 shrink-0 fill-amber-400 text-amber-400" />}
        {t(personal ? 'favorites.intro' : 'collections.picksIntro')} · {t('common.seriesCount', { count: result.total })}
      </h2>
      {personal && !result.total && (
        <Link to="/manga" className="mt-5 inline-block rounded-lg bg-gray-800 p-3 text-komgaPrimary">{t('favorites.browse')}</Link>
      )}
      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
        {result.items.map(item => (
          <div key={item.id} className="relative min-w-0">
            <Link to={`/series/${item.id}`} className="block min-w-0 text-sm text-gray-200 hover:text-komgaPrimary">
              <div className="mb-2 grid aspect-2/3 place-items-center overflow-hidden rounded-xl border border-gray-800 bg-gray-900">
                {item.cover_path
                  ? <img src={`/api/thumbnails/${item.cover_path}`} alt="" loading="lazy" className="size-full object-cover" />
                  : <BookOpen className="size-8 text-gray-600" />}
              </div>
              <p title={item.title || item.name} className="truncate">{item.title || item.name}</p>
              <p className="truncate text-xs text-gray-400">{libraries.get(item.library_id)}</p>
            </Link>
            <div className="absolute right-1 top-1 rounded-full bg-black/75">
              <PersonalFavorite series={item} />
            </div>
          </div>
        ))}
      </div>
      {(page > 1 || result.has_more) && (
        <div className="mt-4 flex items-center justify-center gap-4 text-sm text-white">
          <button className="p-3 disabled:opacity-40" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('home.pagination.prev')}</button>
          {page}
          <button className="p-3 disabled:opacity-40" disabled={!result.has_more} onClick={() => setPage(page + 1)}>{t('home.pagination.next')}</button>
        </div>
      )}
    </section>
  );
}
