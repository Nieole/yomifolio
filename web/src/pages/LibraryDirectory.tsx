import { Library, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { LibraryView } from '../api/generated';
import { useI18n } from '../i18n/LocaleProvider';
import { useAuth } from '../auth/AuthProvider';
import { useState } from 'react';
import { STATS_REFRESH } from '../session/refreshScopes';
import { InsightNotice } from './insights/InsightNotice';
import { useInsightPanel } from './insights/useInsightPanel';

const previewSize = 6;

export default function Libraries() {
  const { t } = useI18n();
  const panel = useInsightPanel<LibraryView[]>('/api/libraries', { refresh: STATS_REFRESH });
  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-8 space-y-4">
      <InsightNotice panel={panel} label={t('insights.libraries')} />
      {panel.data && <LibraryDirectory libraries={panel.data} full />}
    </div>
  );
}

export function LibraryDirectory({ libraries, full = false }: { libraries: LibraryView[]; full?: boolean }) {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const many = libraries.length > previewSize;
  const matches = term ? libraries.filter(library => library.name.toLowerCase().includes(term)) : libraries;
  const visible = full || expanded || term ? matches : matches.slice(0, previewSize);
  const Heading = full ? 'h1' : 'h2';
  const title = t(full ? 'dashboard.libraries.all' : 'dashboard.libraries.title');

  return (
    <section aria-label={title} className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <Heading className={full ? 'text-2xl font-bold text-white' : 'text-lg font-semibold text-white'}>{title}</Heading>
        {isAdmin && (
          <button type="button" aria-label={t('layout.sidebar.addLibrary')} title={t('layout.sidebar.addLibrary')}
            className="rounded-lg bg-komgaPrimary/10 p-2 text-komgaPrimary hover:bg-komgaPrimary/20"
            onClick={() => window.dispatchEvent(new Event('yomifolio:open-add-library'))}>
            <Plus className="size-5" />
          </button>
        )}
        {!full && <Link to="/libraries" className="ml-auto text-sm text-komgaPrimary hover:underline">{t('dashboard.libraries.viewAll')}</Link>}
      </div>
      {(many || query) && (
        <div className="flex items-center gap-3 text-sm">
          <input data-page-search type="search" aria-label={t('layout.sidebar.searchLibraries')} placeholder={t('layout.sidebar.searchLibraries')}
            className="min-w-0 w-full max-w-md bg-gray-900 text-white border border-gray-700 rounded-lg px-3 py-2"
            value={query} onChange={event => setQuery(event.target.value)} />
          {query && <button className="shrink-0 text-komgaPrimary py-2" onClick={() => setQuery('')}>{t('dashboard.libraries.clear')}</button>}
          {!full && !term && many && (
            <button className="shrink-0 text-komgaPrimary py-2" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {t(expanded ? 'dashboard.libraries.collapse' : 'dashboard.libraries.expand')}
            </button>
          )}
        </div>
      )}
      {!visible.length && <p role="status" className="text-gray-400">{t(libraries.length ? 'dashboard.libraries.noMatches' : isAdmin ? 'layout.sidebar.noLibraries' : 'navigation.noLibraries')}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {visible.map(library => (
          <Link key={library.id} to={`/library/${library.id}`}
            className="flex items-center gap-3 rounded-xl border border-gray-800 bg-komgaSurface p-4 text-white hover:border-komgaPrimary focus-visible:outline-komgaPrimary">
            <Library className="size-5 shrink-0 text-komgaPrimary" />
            <span className="wrap-anywhere">{library.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
