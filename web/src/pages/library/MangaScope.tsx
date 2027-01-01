import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { LayoutOutletContext } from '../../components/layout/types';
import { useI18n } from '../../i18n/LocaleProvider';

interface ScopeProps {
  libraryId: string;
  onLibraryChange: (value: string) => void;
}

export function MangaScope({ libraryId, onLibraryChange }: ScopeProps) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const layout = useOutletContext<LayoutOutletContext | null>();
  const books = params.get('view') === 'books';
  const next = new URLSearchParams();
  if (!books) next.set('view', 'books');
  if (libraryId !== '0') next.set('libraryId', libraryId);
  const keyword = params.get('q');
  if (keyword) next.set('q', keyword);
  const option = 'rounded-md px-3 py-1.5';
  const active = option + ' bg-gray-700 text-white';
  const link = (
    <Link className={option + ' text-gray-300 hover:text-komgaPrimary'} title={t('manga.switchHint')}
      to={{ pathname: '/manga', search: next.toString() }}>
      {t(books ? 'manga.series' : 'manga.books')}
    </Link>
  );
  return (
    <>
      <div className="flex rounded-lg bg-gray-900 p-1 text-sm">
        {books ? link : <span className={active}>{t('manga.series')}</span>}
        {books ? <span className={active}>{t('manga.books')}</span> : link}
      </div>
      <select aria-label={t('layout.sidebar.libraries')} value={libraryId}
        onChange={event => onLibraryChange(event.target.value)}
        className="max-w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white">
        <option value="0">{t('organize.filters.allLibraries')}</option>
        {layout?.libraries.map(lib => <option key={lib.id} value={lib.id}>{lib.name}</option>)}
      </select>
    </>
  );
}
