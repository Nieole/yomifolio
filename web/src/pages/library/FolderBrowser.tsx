import { usePageKeys } from '../../hooks/usePageKeys';
import { LibraryActionsButton } from '../../components/layout/LibraryActionsButton';
import { Folder, ArrowUp } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import type { FolderPage } from '../../api/generated';
import { errorCode, getApiErrorMessage, HttpError, sendJSON } from '../../api/http';
import type { LayoutOutletContext } from '../../components/layout/types';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { useBrowseEntry } from '../../session/BrowseHistoryProvider';
import { folderURL, useModeKey } from './hooks/useFolderMode';
import { writePreference } from '../../utils/browserPreferences';

export function LibraryMode({ id, folders = false }: { id: string; folders?: boolean }) {
  const { t } = useI18n();
  const key = useModeKey(id);
  const layout = useOutletContext<LayoutOutletContext | null>();
  const library = layout?.libraries.find(item => item.id === Number(id));
  const active = 'rounded-md bg-gray-700 px-3 py-2 text-white';
  return (
    <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-gray-900 p-1 text-sm">
      {folders
        ? <Link className="px-3 py-2 text-gray-300 hover:text-komgaPrimary" to={`/library/${id}?view=series`}
          onClick={() => writePreference(key, 'series')}>{t('manga.series')}</Link>
        : <span className={active}>{t('manga.series')}</span>}
      {folders
        ? <span className={active}>{t('folder.mode')}</span>
        : <Link className="px-3 py-2 text-gray-300 hover:text-komgaPrimary" to={folderURL(id)}
          onClick={() => writePreference(key, 'folders')}>{t('folder.mode')}</Link>}
      {library && layout?.showActions ? <LibraryActionsButton library={library} inside /> : <details className="text-gray-300">
        <summary className="cursor-pointer px-3 py-2 hover:text-white">{t('organize.more')}</summary>
        <Link className="block rounded-md bg-gray-800 px-3 py-2 hover:text-white" to={`/organize?library_id=${id}`}>
          {t('layout.sidebar.organize')}
        </Link>
      </details>}
    </div>
  );
}

const limit = 60;

export function FolderBrowser({ id }: { id: string }) {
  const layout = useOutletContext<LayoutOutletContext | null>();
  const { t } = useI18n();
  const [params] = useSearchParams();
  const entry = useBrowseEntry();
  const target = useRef<HTMLAnchorElement>(null);
  const locateSeries = params.get('locateSeries');
  const path = params.get('folder') ?? '';
  const requestedPage = Number(params.get('page') ?? 1);
  const [result, setResult] = useState<FolderPage | null>();
  const [message, setMessage] = useState('');
  const request = useLatestRequest({
    scope: id, refresh: [{ libraryId: id }], onRefresh: () => load(),
  });
  const load = useCallback(() => {
    void request.run(signal => sendJSON<FolderPage>('GET', '/api/books/folder', {
      query: { libraryId: id, folder: path, page: requestedPage, limit, locateSeries }, signal,
    }), { onSuccess: setResult, onError: error => {
      const fallback = errorCode(error) === 'library_not_found' ? 'navigation.missing'
        : error instanceof HttpError && error.status === 403 ? 'folder.denied'
        : error instanceof HttpError && error.status === 404 ? 'folder.gone'
        : 'folder.failed';
      setMessage(getApiErrorMessage(error, t(fallback)));
      setResult(null);
    } });
  }, [path, id, requestedPage, locateSeries, request, t]);
  useEffect(load, [load]);

  const folder = result?.folder ?? path;
  const page = result?.page ?? requestedPage;
  const focus = result?.focus_book_id;
  useEffect(() => {
    if (focus && !entry?.scroll) target.current?.focus();
  }, [focus, entry]);

  const parts = result && folder ? folder.split('/') : [];
  const pages = Math.ceil((result?.total ?? 0) / limit);
  const navigate = useNavigate();
  usePageKeys(pages > 1 ? () => navigate(folderURL(id, folder)) : undefined, pages > 1 ? () => navigate(folderURL(id, folder, pages)) : undefined);
  const link = 'inline-flex items-center gap-1 min-h-11 text-sky-300 hover:underline';
  return (
    <div className="page-content py-6 [overflow-wrap:anywhere]">
      <nav aria-label={t('library.breadcrumb')} className="flex flex-wrap items-center gap-2 text-sm text-gray-400">
        <Link to="/libraries" className="hover:underline">{t('layout.sidebar.libraries')}</Link> /
        <Link to={folderURL(id)} className="hover:underline">{t('folder.root')}</Link>
        {parts.map((part, i) => (
          <span className="min-w-0" key={i}>/ <Link className="hover:underline"
            to={folderURL(id, parts.slice(0, i + 1).join('/'))}>{part}</Link></span>
        ))}
      </nav>
      <h1 className="my-4 text-2xl font-bold text-white">{layout?.libraries.find(lib => lib.id === Number(id))?.name}</h1>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <LibraryMode id={id} folders />
        {parts.length > 0 && <Link className={link} to={folderURL(id, parts.slice(0, -1).join('/'))}>
          <ArrowUp size={16} />{t('folder.up')}
        </Link>}
      </div>
      {result === undefined && <p role="status">{t('common.loading')}</p>}
      {result === null && <p role="alert"><span>{message}</span> <button className={link} onClick={load}>{t('common.retry')}</button></p>}
      {result?.empty_library && (
        <div className="space-y-2">
          <p role="status">{t(`navigation.${result.empty_library}`)}</p>
          {result.empty_library !== 'scanning' && (layout?.scanLibrary
            ? <button className={link} onClick={() => void layout.scanLibrary?.(Number(id)).then(load)}>{t('navigation.scan')}</button>
            : <p>{t('navigation.contact')}</p>)}
          <button className={link} onClick={load}>{t('navigation.refresh')}</button>
        </div>
      )}
      {result && !result.empty_library && !result.items.length && <p role="status">{t('manga.none')} {page > 1 &&
        <Link className={link} to={folderURL(id, folder)}>{t('navigation.firstPage')}</Link>}</p>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {result?.items.map(item => (
          <div key={item.name} className="min-w-0 text-sm">
            <Link className={`group block rounded-lg text-white hover:text-komgaPrimary ${item.book_id === focus ? 'ring-2 ring-komgaPrimary' : ''}`}
              ref={item.book_id === focus ? target : undefined}
              to={item.directory ? folderURL(id, [...parts, item.name].join('/')) : `/reader/${item.book_id}`}>
              <div className="relative mb-2 overflow-hidden rounded-lg bg-gray-900 group-hover:ring-2 group-hover:ring-komgaPrimary">
                <img loading="lazy" alt="" src={`/api/covers/${item.book_id}`} className="aspect-2/3 w-full object-cover" />
                {item.directory && <span className="absolute bottom-2 left-2 rounded-lg bg-gray-950/90 p-2 text-amber-300"><Folder fill="currentColor" /></span>}
              </div>
              {item.name}
            </Link>
            {!item.directory && (
              <Link aria-label={`${t('folder.series')} ${item.name}`} className={link} to={`/series/${item.series_id}`}>
                {t('folder.series')}
              </Link>
            )}
          </div>
        ))}
      </div>
      {pages > 1 && <div className="my-6 flex flex-wrap items-center justify-center gap-5">
        {page > 1 && <Link className={link} to={folderURL(id, folder, page - 1)}>{t('home.pagination.prev')}</Link>}
        {t('home.pagination.currentPage', { page, total: pages })}
        {page < pages && <Link className={link} to={folderURL(id, folder, page + 1)}>{t('home.pagination.next')}</Link>}
      </div>}
    </div>
  );
}
