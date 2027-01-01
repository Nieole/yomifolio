import { Suspense, lazy } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, Loader2, Terminal } from 'lucide-react';
import { PageShell, PageHeader } from '../components/PageShell';
import { useI18n } from '../i18n/LocaleProvider';
import type { RunSnapshot } from '../features/task-observation/types';

const BackgroundTasks = lazy(() => import('./BackgroundTasks'));
const Logs = lazy(() => import('./Logs'));

type TabKey = 'tasks' | 'logs';

export default function Ops() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'logs' ? 'logs' : 'tasks';
  const runID = searchParams.get('run_id');

  const setTab = (tab: TabKey) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    if (tab === 'tasks' && activeTab === 'tasks') next.delete('run_id');
    setSearchParams(next);
  };

  const viewRawLogs = (run: RunSnapshot) => {
    setSearchParams({ tab: 'logs', run_id: String(run.run_id) });
  };

  const clearRunID = () => {
    setSearchParams({ tab: 'logs' });
  };

  const tabs: { key: TabKey; label: string; icon: typeof Activity }[] = [
    { key: 'tasks', label: t('ops.tab.tasks'), icon: Activity },
    { key: 'logs', label: t('ops.tab.logs'), icon: Terminal },
  ];

  return (
    <PageShell maxWidth="full">
      <PageHeader
        badge={{ icon: <Activity className="h-3.5 w-3.5" />, label: t('ops.badge') }}
        title={t('ops.title')}
        description={t('ops.description')}
      />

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
            </button>
          );
        })}
      </div>

      <Suspense
        fallback={
          <div className="flex min-h-[40vh] items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-komgaPrimary" />
          </div>
        }
      >
        {activeTab === 'tasks'
          ? <BackgroundTasks key={runID} selectedID={runID} embedded onViewRawLogs={viewRawLogs} />
          : <Logs key={runID} embedded runID={runID || undefined} onClearRunID={runID ? clearRunID : undefined} />}
      </Suspense>
    </PageShell>
  );
}
