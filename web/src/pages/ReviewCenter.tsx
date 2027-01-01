import { lazy, Suspense } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { GitCompareArrows, Loader2, ShieldCheck, UserCheck } from 'lucide-react';
import { PageShell, PageHeader } from '../components/PageShell';
import { useI18n } from '../i18n/LocaleProvider';
import type { LayoutOutletContext } from '../components/layout/types';
import { usePageReviewSummary } from '../features/review-queue/useReviewSummary';
import { InsightNotice } from './insights/InsightNotice';

const MetadataReviews = lazy(() => import('./MetadataReviews'));
const IdentificationPending = lazy(() => import('./identification-pending'));

type TabKey = 'metadata' | 'identification';

export default function ReviewCenter() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'identification' ? 'identification' : 'metadata';
  const { libraries } = useOutletContext<LayoutOutletContext>();
  const libraryId = searchParams.get('library_id') || '0';
  const summary = usePageReviewSummary(libraryId);
  const counts = summary.data?.counts;

  const update = (tab: TabKey, library: string) => {
    setSearchParams(library === '0' ? { tab } : { tab, library_id: library });
  };

  const tabs: { key: TabKey; label: string; icon: typeof GitCompareArrows; count: number | undefined }[] = [
    { key: 'metadata', label: t('reviewCenter.tab.metadata'), icon: GitCompareArrows, count: counts?.metadata },
    { key: 'identification', label: t('reviewCenter.tab.identification'), icon: UserCheck, count: counts?.identification },
  ];

  return (
    <PageShell maxWidth="full">
      <PageHeader
        badge={{ icon: <ShieldCheck className="h-3.5 w-3.5" />, label: t('reviewCenter.badge') }}
        title={t('reviewCenter.title')}
        description={t('reviewCenter.description')}
      />

      <select aria-label={t('metadataReviews.allLibraries')} value={libraryId}
        onChange={event => update(activeTab, event.target.value)}
        className="max-w-full rounded-xl border border-white/10 bg-gray-950 px-3 py-2.5 text-sm text-white">
        <option value="0">{t('metadataReviews.allLibraries')}</option>
        {libraries.map(library => <option key={library.id} value={library.id}>{library.name}</option>)}
        {libraryId !== '0' && !libraries.some(library => String(library.id) === libraryId) &&
          <option value={libraryId}>#{libraryId}</option>}
      </select>
      <InsightNotice panel={summary} label={t('reviewCenter.title')} />
      <div className="flex flex-wrap gap-1 rounded-xl border border-gray-800 bg-gray-950/60 p-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              aria-pressed={isActive}
              onClick={() => update(tab.key, libraryId)}
              className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all ${
                isActive
                  ? 'bg-komgaPrimary text-white shadow-lg shadow-komgaPrimary/20'
                  : 'text-gray-400 hover:bg-gray-800/50 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              {tab.count != null && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-gray-800 text-gray-300'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <Suspense
        fallback={
          <div className="flex min-h-[40vh] items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-komgaPrimary" />
          </div>
        }
      >
        {activeTab === 'metadata' ? (
          <MetadataReviews key={libraryId} libraryId={libraryId} onReviewChange={summary.retry} />
        ) : (
          <IdentificationPending key={libraryId} libraryId={libraryId} onChange={summary.retry} />
        )}
      </Suspense>
    </PageShell>
  );
}
