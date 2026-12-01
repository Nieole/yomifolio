import { useCallback, useState, useEffect, lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { GitCompareArrows, Layers3, Loader2, ShieldCheck, UserCheck } from 'lucide-react';
import { PageShell, PageHeader } from '../components/PageShell';
import { useI18n } from '../i18n/LocaleProvider';
import { localeHeaders, query, throwIfNotOk } from '../api/http';
import type { AwaitingPage } from '../api/generated';
import { useLatestRequest } from '../hooks/useLatestRequest';

const MetadataReviews = lazy(() => import('./MetadataReviews'));
const AIGroupingReviews = lazy(() => import('./AIGroupingReviews'));
const IdentificationPending = lazy(() => import('./identification-pending'));

type TabKey = 'metadata' | 'ai-grouping' | 'identification';

export default function ReviewCenter() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('tab') as TabKey) || 'metadata';
  const [metadataCount, setMetadataCount] = useState<number>(0);
  const [aiGroupingCount, setAiGroupingCount] = useState<number>(0);
  const [pendingCount, setPendingCount] = useState<number>(0);

  const setTab = (tab: TabKey) => {
    setSearchParams({ tab }, { replace: true });
  };

  // 两份计数各自只认最新一次：审核处理完连着刷新时，先发的计数晚到也不盖掉后发的。
  // 取不到时不调任何 handler：请求失败不代表「没有待办」，清零会让角标消失，用户以为已处理完；
  // 保留上一次的计数更接近真实状态。
  const summaryRequest = useLatestRequest();
  const pendingRequest = useLatestRequest();
  const refreshCounts = useCallback(() => {
    void summaryRequest.run(async (signal) => {
      const res = await fetch('/api/reviews/inbox/summary', { headers: localeHeaders(), signal });
      await throwIfNotOk(res);
      return (await res.json()) as { counts?: { metadata?: number; ai_grouping?: number } } | null;
    }, {
      onSuccess: (data) => {
        setMetadataCount(data?.counts?.metadata ?? 0);
        setAiGroupingCount(data?.counts?.ai_grouping ?? 0);
      },
    });
    void pendingRequest.run(async (signal) => {
      const res = await fetch(`/api/identification/pending${query({ limit: 0 })}`, { headers: localeHeaders(), signal });
      await throwIfNotOk(res);
      return (await res.json()) as AwaitingPage;
    }, {
      onSuccess: (data) => setPendingCount(data.total),
    });
  }, [summaryRequest, pendingRequest]);

  // Fetch pending counts
  useEffect(() => {
    refreshCounts();
  }, [refreshCounts]);

  const tabs: { key: TabKey; label: string; icon: typeof GitCompareArrows; count: number }[] = [
    { key: 'metadata', label: t('reviewCenter.tab.metadata'), icon: GitCompareArrows, count: metadataCount },
    { key: 'ai-grouping', label: t('reviewCenter.tab.aiGrouping'), icon: Layers3, count: aiGroupingCount },
    { key: 'identification', label: t('reviewCenter.tab.identification'), icon: UserCheck, count: pendingCount },
  ];

  return (
    <PageShell maxWidth="full">
      <PageHeader
        badge={{ icon: <ShieldCheck className="h-3.5 w-3.5" />, label: t('reviewCenter.badge') }}
        title={t('reviewCenter.title')}
        description={t('reviewCenter.description')}
      />

      {/* Tab bar */}
      <div className="flex gap-1 rounded-xl border border-gray-800 bg-gray-950/60 p-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setTab(tab.key)}
              className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all ${
                isActive
                  ? 'bg-komgaPrimary text-white shadow-lg shadow-komgaPrimary/20'
                  : 'text-gray-400 hover:bg-gray-800/50 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              {tab.count > 0 && (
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
          <MetadataReviews embedded onReviewChange={refreshCounts} />
        ) : activeTab === 'identification' ? (
          <IdentificationPending onChange={refreshCounts} />
        ) : (
          <AIGroupingReviews embedded onReviewChange={refreshCounts} />
        )}
      </Suspense>
    </PageShell>
  );
}
