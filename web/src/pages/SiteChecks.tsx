import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { HealthReport } from '../api/generated';
import { getApiErrorMessage, sendJSON } from '../api/http';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DuplicatesPanel } from '../components/DuplicatesPanel';
import { useToast } from '../components/ToastProvider';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { useI18n } from '../i18n/LocaleProvider';

const actions = {
  identity: { label: 'organize.identity.rebuild', path: '/api/system/rebuild-file-identities', queued: 'organize.toast.identityQueued' },
  reconcile: { label: 'organize.action.reconcile', path: '/api/system/koreader/reconcile', queued: 'organize.toast.koreaderQueued' },
};

export function SiteChecks() {
  const { t, formatNumber } = useI18n();
  const { showToast } = useToast();
  const [reason, setReason] = useState('');
  const [report, setReport] = useState<HealthReport | null>(null);
  const [pending, setPending] = useState<keyof typeof actions | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const request = useLatestRequest({ refresh: { area: 'organize' }, onRefresh: () => load() });
  const load = useCallback(() => {
    setLoading(true);
    void request.run((signal) => sendJSON<HealthReport>('GET', '/api/health/report', {
      signal, query: { scope: 'site', limit: 80 },
    }), {
      onSuccess: setReport,
      onError: err => { setReason(getApiErrorMessage(err, '')); setReport(null); },
      onSettled: () => setLoading(false),
    });
  }, [request]);
  useEffect(load, [load]);

  const confirm = () => {
    if (!pending || busy) return;
    const action = actions[pending];
    setPending(null);
    setBusy(true);
    void request.write((signal) => sendJSON('POST', action.path, { signal }), {
      invalidates: { areas: ['organize'] },
      onSuccess: () => showToast(t(action.queued)),
      onError: error => showToast(getApiErrorMessage(error, t('organize.toast.actionFailed')), 'error'),
      onSettled: () => setBusy(false),
    });
  };

  const button = 'rounded-lg border border-gray-700 px-3 py-2 text-sm text-white hover:bg-gray-800 disabled:opacity-50';
  return (
    <section aria-label={t('organize.site')} className="space-y-4 rounded-2xl border border-amber-500/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-amber-300">{t('organize.site')}</h2>
        <button className={button} disabled={loading} onClick={load}>{t('organize.refreshSite')}</button>
      </div>
      <p className="text-sm text-gray-300">{t('organize.siteHint')}</p>
      {!loading && !report && <p role="alert">{reason || t('organize.toast.loadFailed')}</p>}
      {report?.summary.map(({ type, count }) => (
        <details key={type} className="rounded-xl bg-gray-900 p-3 text-sm">
          <summary className="cursor-pointer font-medium text-white">{t(`organize.issue.${type}`)} · {formatNumber(count)}</summary>
          <div className="max-h-72 overflow-auto">
            {report.issues.filter(issue => issue.type === type).map((issue, index) => (
              <Link key={index} className="block py-2 text-gray-300 hover:underline [overflow-wrap:anywhere]"
                to={issue.book_id ? `/reader/${issue.book_id}` : '/settings/koreader'}>
                {[issue.library_name, issue.series_name, issue.path, issue.detail].filter(Boolean).join(' / ')}
              </Link>
            ))}
          </div>
        </details>
      ))}
      <div className="flex flex-wrap gap-3">
        <button className={button} disabled={busy} onClick={() => setPending('identity')}>{t(actions.identity.label)}</button>
        {report?.summary.some(item => item.type === 'unmatched_koreader') &&
          <button className={button} disabled={busy} onClick={() => setPending('reconcile')}>{t(actions.reconcile.label)}</button>}
      </div>
      <DuplicatesPanel />
      {pending && <ConfirmDialog open tone="warning" title={t(actions[pending].label)}
        description={t(`organize.confirm.${pending}`)} onClose={() => setPending(null)} onConfirm={confirm} />}
    </section>
  );
}
