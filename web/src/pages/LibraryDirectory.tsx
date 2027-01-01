import { LibraryActionsButton } from '../components/layout/LibraryActionsButton';
import { ArrowDown, ArrowUp, Library, Pin, PinOff, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { sendJSON } from '../api/http';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { CATALOG_CHANGED } from '../session/refreshHits';
import type { LibraryOrder, LibraryView } from '../api/generated';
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
      {panel.data && <LibraryDirectory libraries={panel.data} full refreshing={panel.pending || panel.failed} />}
    </div>
  );
}

export function LibraryDirectory({ libraries, full = false, refreshing = false }: { libraries: LibraryView[]; full?: boolean; refreshing?: boolean }) {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const many = libraries.length > previewSize;
  const matches = term ? libraries.filter(library => library.name.toLowerCase().includes(term)) : libraries;
  const visible = full || expanded || term ? matches : matches.slice(0, previewSize);
  const request = useLatestRequest();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const pinned = libraries.filter(item => item.pinned).length;

  function move(library: LibraryView, target: number, pinnedCount: number) {
    if (saving || refreshing) return;
    const order = libraries.map(item => item.id);
    order.splice(order.indexOf(library.id), 1);
    order.splice(target, 0, library.id);
    const body: LibraryOrder = { order, pinned_count: pinnedCount };
    setSaving(true);
    setFailed(false);
    void request.write(signal => sendJSON<LibraryOrder>('PUT', '/api/preferences/libraries', { body, signal }), {
      invalidates: CATALOG_CHANGED,
      onSettled: () => setSaving(false),
      onError: () => setFailed(true),
    });
  }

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
      {full && libraries.length > 0 && <p className="text-sm text-gray-400">{t('dashboard.libraries.orderHint')}</p>}
      {failed && <p role="alert" className="text-red-400">{t('dashboard.libraries.orderFailed')}</p>}
      <div className={full ? 'space-y-2' : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3'}>
        {visible.map((library, index) => {
          const Icon = library.pinned ? Pin : Library;
          const toggle = t(library.pinned ? 'dashboard.libraries.unpin' : 'dashboard.libraries.pin');
          function control(label: string, Symbol: typeof Pin, target: number, count: number, blocked = false) {
            const disabled = blocked || saving || refreshing;
            return <button type="button" title={label} aria-label={label + ' ' + library.name} aria-disabled={disabled}
              className="p-3 rounded-lg text-gray-300 hover:bg-gray-800 aria-disabled:opacity-40 focus-visible:outline-komgaPrimary"
              onClick={() => { if (!disabled) move(library, target, count); }}>
              <Symbol className="size-5" />
            </button>;
          }
          return <div key={library.id} className="flex items-center rounded-xl border border-gray-800 bg-komgaSurface text-white hover:border-komgaPrimary">
            <Link to={`/library/${library.id}`} className="min-w-0 flex-1 self-stretch flex items-center gap-3 p-4 rounded-xl focus-visible:outline-komgaPrimary">
              <Icon className="size-5 shrink-0 text-komgaPrimary" />
              <span className="wrap-anywhere">{library.name}</span>
            </Link>
            {full && <div className="flex shrink-0 pr-1">
              {control(toggle, library.pinned ? PinOff : Pin, library.pinned ? pinned - 1 : 0, pinned + (library.pinned ? -1 : 1))}
              {!term && <>
                {control(t('dashboard.libraries.up'), ArrowUp, index - 1, pinned, index === 0 || index === pinned)}
                {control(t('dashboard.libraries.down'), ArrowDown, index + 1, pinned, index === libraries.length - 1 || index === pinned - 1)}
              </>}
              {isAdmin && <LibraryActionsButton library={library} />}
            </div>}
          </div>;
        })}
      </div>
    </section>
  );
}
