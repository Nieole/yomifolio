import { Link } from 'react-router-dom';
import type { AwaitingPage, HealthReport, ReviewInboxSummary, TaskSummary } from '../api/generated';
import { useI18n } from '../i18n/LocaleProvider';
import { useSessionRunPush } from '../session/ApplicationSessionProvider';
import { REVIEW_BANNER_REFRESH } from '../session/refreshScopes';
import { InsightNotice } from './insights/InsightNotice';
import { useInsightPanel } from './insights/useInsightPanel';

export function HomeAdmin() {
  const { t, formatNumber } = useI18n();
  const pending = useInsightPanel<AwaitingPage>('/api/identification/pending?limit=0', { refresh: REVIEW_BANNER_REFRESH });
  const reviews = useInsightPanel<ReviewInboxSummary>('/api/reviews/inbox/summary', { refresh: REVIEW_BANNER_REFRESH });
  const tasks = useInsightPanel<TaskSummary[]>('/api/system/tasks/summary');
  const issues = useInsightPanel<HealthReport>('/api/health/report?limit=1', { refresh: { area: 'organize' } });
  useSessionRunPush(frame => { if (frame.run?.finished_at) tasks.retry(); });

  const cards = [
    { label: t('dashboard.pending'), to: '/reviews?tab=identification', panel: pending, count: pending.data?.total },
    { label: t('dashboard.reviews'), to: '/reviews?tab=metadata', panel: reviews, count: reviews.data?.counts?.metadata },
    { label: t('dashboard.tasks'), to: '/ops?tab=tasks', panel: tasks, count: tasks.data?.filter(task =>
      task.last_run?.status === 'failed' || task.last_run?.status === 'interrupted' || task.stall_reason).length },
    { label: t('dashboard.issues'), to: '/organize', panel: issues, count: issues.data?.summary?.reduce((sum, item) => sum + item.count, 0) },
  ];
  return <section className="space-y-3">
    <h2 className="text-lg font-semibold text-white">{t('dashboard.admin')}</h2>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map(({ label, to, count, panel }) => <Link key={to} to={to}
        title={panel === reviews && count ? t('dashboard.reviewPending.label', { count }) : undefined}
        className="rounded-xl border border-gray-800 bg-komgaSurface p-4 text-sm text-gray-300 hover:border-komgaPrimary">
        {label}
        <span className="mt-2 block text-lg font-semibold text-komgaPrimary">
          {count == null ? panel.pending ? '…' : t('dashboard.unavailable') : formatNumber(count)}
        </span>
      </Link>)}
    </div>
    {cards.map(({ label, to, panel }) => <InsightNotice key={to} label={label} panel={panel} />)}
  </section>;
}
