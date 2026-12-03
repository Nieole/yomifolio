import { useCallback, useEffect, useState } from 'react';
import { localeHeaders, sendJSON, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import type { FranchiseState } from '../../api/generated';

export function FranchiseRepairStatus({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useI18n();
  // 作品群投影以合集的形式出现，跟合集区域一起刷新。
  const request = useLatestRequest({ refresh: { area: 'collections' }, onRefresh: () => { void load(); } });
  const [state, setState] = useState<FranchiseState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const apply = useCallback((data: FranchiseState) => {
    if (typeof data.available !== 'boolean') { setLoadFailed(true); return; }
    setState(data);
    setLoadFailed(false);
  }, []);
  const load = useCallback(() => request.run(async (signal) => {
    const res = await fetch('/api/franchise-state', { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as FranchiseState;
  }, { onSuccess: apply, onError: () => setLoadFailed(true) }), [request, apply]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!state?.stale) return;
    const timer = window.setInterval(() => { void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [load, state?.stale]);

  // 重建答复的就是重建之后的状态；作品群以合集的形式出现，重建提交之后合集区域重取。失败不广播，重读一次状态。
  const retry = () => {
    setRetrying(true);
    setRetryFailed(false);
    void request.write((signal) => sendJSON<FranchiseState>('POST', '/api/system/rebuild-franchises', { signal }), {
      invalidates: { areas: ['collections'] },
      onSuccess: apply,
      onError: () => {
        setRetryFailed(true);
        void load();
      },
      onSettled: () => setRetrying(false),
    });
  };
  if (!loadFailed && (!state || !state.stale)) return null;
  const text = loadFailed ? t('franchise.stateFailed')
    : !state?.available ? t(state?.status === 'failed' ? 'franchise.unavailableFailed' : 'franchise.unavailable')
      : state.status === 'failed' ? t('franchise.failedStale') : t('franchise.updatingStale');
  return <div role="status" className="mb-4 rounded-lg border border-amber-700 bg-amber-950/40 p-4 text-sm text-amber-100">
    <p>{text}</p>
    {retryFailed && <p>{t('franchise.retryFailed')}</p>}
    {loadFailed && <button type="button" onClick={() => { void load(); }} className="mt-2 underline">{t('franchise.refresh')}</button>}
    {isAdmin && state?.stale && <button type="button" disabled={retrying} onClick={() => { void retry(); }} className="mt-2 underline disabled:opacity-50">{t('franchise.retry')}</button>}
  </div>;
}
