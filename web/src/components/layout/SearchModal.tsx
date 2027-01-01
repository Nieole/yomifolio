import { Image as ImageIcon, Search, X } from 'lucide-react';
import { isSeriesHit, type GlobalSearchSession } from './useGlobalSearch';
import { ModalShell } from '../ui/ModalShell';
import { useI18n } from '../../i18n/LocaleProvider';

interface SearchModalProps {
  session: GlobalSearchSession;
  libraries: { id: number; name: string }[];
}

export function SearchModal({ session, libraries }: SearchModalProps) {
  const {
    isSearchModalOpen: open, setIsSearchModalOpen,
    searchQuery, setSearchQuery, resetSearch, searchTarget, setSearchTarget,
    searchStatus, retrySearch, searchResults, hasMore, appendStatus, loadMore,
    selectedIndex, setSelectedIndex, selectResult, handleSearchKeyDown,
  } = session;
  const { t } = useI18n();
  if (!open) return null;
  const names = new Map(libraries.map(lib => [lib.id, lib.name]));

  return (
    <ModalShell
      open={open}
      onClose={() => setIsSearchModalOpen(false)}
      title={t('searchModal.title')}
      description={t('searchModal.description')}
      icon={<Search className="h-5 w-5" />}
      size="standard"
      placement="top"
      bodyClassName="flex min-h-0 flex-col overflow-hidden p-0"
      panelClassName="max-h-[78dvh]"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center border-b border-gray-800 px-4 shrink-0">
          <Search className="w-5 h-5 shrink-0 text-gray-400" />
          <input
            autoFocus
            type="text"
            placeholder={t('searchModal.placeholder')}
            value={searchQuery}
            aria-busy={searchStatus === 'loading' || searchStatus === 'debouncing'}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            className="min-w-0 flex-1 bg-transparent border-none py-4 px-4 text-white focus:outline-hidden focus:ring-0 text-lg placeholder-gray-500"
          />
          {searchQuery && (
            <button onClick={resetSearch} aria-label={t('searchModal.clear')} className="shrink-0 p-1 text-gray-500 hover:text-white rounded-md transition-colors">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="flex items-center space-x-2 border-b border-gray-800 bg-gray-950/40 px-4 py-3 shrink-0">
          <span className="text-xs text-gray-500 mr-2">{t('searchModal.scope')}</span>
          <button
            aria-pressed={searchTarget === 'all'}
            onClick={() => setSearchTarget('all')}
            className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${searchTarget === 'all' ? 'bg-komgaPrimary text-white' : 'bg-gray-800 text-gray-400 hover:text-white'}`}
          >
            {t('searchModal.scope.all')}
          </button>
          <button
            aria-pressed={searchTarget === 'series'}
            onClick={() => setSearchTarget('series')}
            className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${searchTarget === 'series' ? 'bg-komgaPrimary text-white' : 'bg-gray-800 text-gray-400 hover:text-white'}`}
          >
            {t('searchModal.scope.series')}
          </button>
          <button
            aria-pressed={searchTarget === 'book'}
            onClick={() => setSearchTarget('book')}
            className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${searchTarget === 'book' ? 'bg-komgaPrimary text-white' : 'bg-gray-800 text-gray-400 hover:text-white'}`}
          >
            {t('searchModal.scope.book')}
          </button>
        </div>

        {searchQuery.trim() && (
          <button onClick={session.openResults} className="shrink-0 py-3 text-sm font-medium text-komgaPrimary hover:underline">
            {t('searchModal.full')}
          </button>
        )}
        <div ref={session.resultsPane} className="overflow-y-auto flex-1 p-2">
          <div role="status" aria-live="polite" aria-atomic="true" className="text-center text-gray-500 text-sm">
            {searchStatus === 'debouncing' ? <p className="py-14">{t('searchModal.waiting')}</p>
              : searchStatus === 'loading' ? <p className="py-14">{t('searchModal.loading')}</p>
              : searchStatus === 'success' ? (searchResults.length ? <p className="py-3">{t('searchModal.loaded', { count: searchResults.length })} · {t(hasMore ? 'searchModal.more' : 'searchModal.end')}{appendStatus === 'loading' ? ` · ${t('searchModal.loadingMore')}` : ''}</p> : <p className="py-14">{t('searchModal.empty')}</p>) : null}
          </div>
          {searchStatus === 'error' && (
            <div className="py-14 text-center text-sm">
              <p role="alert" className="text-gray-400">{t('searchModal.error')}</p>
              <button onClick={retrySearch} className="mt-4 rounded-lg bg-komgaPrimary px-4 py-2 text-white hover:opacity-90">{t('searchModal.retry')}</button>
            </div>
          )}
          {searchStatus === 'success' && searchResults.length > 0 ? (
            <div role="listbox" aria-label={t('searchModal.title')} aria-busy={appendStatus === 'loading'}>{searchResults.map((hit, index: number) => {
              const isSeries = isSeriesHit(hit);
              const coverPath = hit.fields?.cover_path;
              const library = names.get(hit.fields?.library_id ?? 0);

              return (
                <div
                  key={hit.id}
                  role="option"
                  aria-selected={index === selectedIndex}
                  onClick={() => selectResult(hit)}
                  onMouseMove={() => setSelectedIndex(index)}
                  className={`flex items-center gap-4 px-4 py-3 cursor-pointer rounded-lg transition-all ${index === selectedIndex ? 'bg-komgaPrimary/10 border-l-4 border-komgaPrimary shadow-md' : 'hover:bg-gray-800/50 border-l-4 border-transparent'}`}
                >
                  <div className="w-12 h-18 sm:w-14 sm:h-20 bg-gray-900 rounded-md overflow-hidden shrink-0 border border-gray-800 shadow-xs relative group-hover:border-komgaPrimary/30 transition-colors">
                    {coverPath ? (
                      <img
                        src={`/api/thumbnails/${coverPath}`}
                        alt={t('common.preview')}
                        className="w-full h-full object-cover transition-transform group-hover:scale-110"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = '';
                          const nextSibling = (e.target as HTMLImageElement).nextElementSibling as HTMLElement | null;
                          if (nextSibling) nextSibling.style.display = 'flex';
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    ) : null}
                    <div className={`absolute inset-0 items-center justify-center bg-gray-800 flex ${coverPath ? 'hidden' : ''}`}>
                      <ImageIcon className="w-6 h-6 text-gray-700" />
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-center">
                    <div className="flex items-center space-x-2 mb-1">
                      {isSeries ? (
                        <span className="px-1.5 py-0.5 rounded-sm bg-blue-500/20 text-blue-400 text-[10px] font-bold tracking-wider shrink-0 border border-blue-500/30 uppercase">
                          {t('searchModal.type.series')}
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-sm bg-emerald-500/20 text-emerald-400 text-[10px] font-bold tracking-wider shrink-0 border border-emerald-500/30 uppercase">
                          {t('searchModal.type.book')}
                        </span>
                      )}
                      <div className="text-base font-bold text-gray-100 truncate group-hover:text-komgaPrimary transition-colors">
                        {hit.fields?.title || hit.id}
                      </div>
                    </div>
                    {library && <span className="text-xs text-gray-300 [overflow-wrap:anywhere]">{library}</span>}
                    <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-2">
                      {isSeries ? (
                        <span>{t('searchModal.seriesAction')}</span>
                      ) : (
                        <>
                          <span className="text-komgaPrimary font-medium truncate max-w-[150px]">{hit.fields?.series_name || t('searchModal.unknownSeries')}</span>
                          <span className="text-gray-700">•</span>
                          <span>{t('searchModal.bookAction')}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}</div>
          ) : searchStatus === 'idle' ? (
            <div className="py-8 text-center text-gray-600 text-sm flex flex-col items-center">
              <Search className="w-8 h-8 mb-3 opacity-20" />
              {t('searchModal.hint')}
            </div>
          ) : null}
          {searchStatus === 'success' && appendStatus === 'error' && <p role="alert" className="py-2 text-center text-sm text-red-400">{t('searchModal.appendError')}</p>}
          {searchStatus === 'success' && appendStatus === 'invalid' && <p role="alert" className="py-2 text-center text-sm text-red-400">{t('searchModal.cursorInvalid')}</p>}
        </div>
        {searchStatus === 'success' && (hasMore || appendStatus === 'invalid') && (
          <div className="shrink-0 border-t border-gray-800 p-3 text-center">
            <button
              onClick={appendStatus === 'invalid' ? retrySearch : loadMore}
              disabled={appendStatus === 'loading'}
              className="rounded-lg bg-komgaPrimary px-4 py-2 text-sm text-white hover:opacity-90 disabled:opacity-50"
            >
              {t(appendStatus === 'invalid' ? 'searchModal.restart' : appendStatus === 'loading' ? 'searchModal.loadingMore' : appendStatus === 'error' ? 'searchModal.retryMore' : 'searchModal.loadMore')}
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
