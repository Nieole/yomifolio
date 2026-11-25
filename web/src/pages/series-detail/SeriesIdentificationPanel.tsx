/**
 * 系列识别区：只读展示识别状态与各来源的识别结论，并提供设为已审定、撤回已审定。识别状态是推导值，
 * 页面只显示服务端返回的视图，不在本地推算。
 */

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Fingerprint, Loader2 } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../../api/client';
import type { SeriesIdentification } from '../../api/generated';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';

export function SeriesIdentificationPanel({ seriesId }: { seriesId: number }) {
  const { t, formatDateTime } = useI18n();
  const { showToast } = useToast();
  const [view, setView] = useState<SeriesIdentification | null>(null);
  const [busy, setBusy] = useState(false);
  // 只在换系列时重读：语言或提示回调的身份变化不该把刚写回的视图冲掉。
  const loadFailed = useRef(() => {});
  loadFailed.current = () => showToast(t('seriesIdentification.loadFailed'), 'error');

  useEffect(() => {
    let cancelled = false;
    setView(null);
    apiClient.get<SeriesIdentification>(`/api/series/${seriesId}/identification`)
      .then((r) => { if (!cancelled) setView(r.data); })
      .catch(() => { if (!cancelled) loadFailed.current(); });
    return () => { cancelled = true; };
  }, [seriesId]);

  const toggle = async (reviewed: boolean) => {
    setBusy(true);
    try {
      const path = `/api/series/${seriesId}/identification/owner-review`;
      const r = reviewed
        ? await apiClient.put<SeriesIdentification>(path)
        : await apiClient.delete<SeriesIdentification>(path);
      setView(r.data);
    } catch (err) {
      showToast(getApiErrorMessage(err, t('seriesIdentification.saveFailed')), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!view) {
    return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-gray-500" /></div>;
  }
  const reviewed = view.status === 'owner_reviewed';
  return (
    <section className="mb-6 rounded-2xl border border-cyan-400/15 bg-gray-950/75 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Fingerprint className="h-4 w-4 text-cyan-300" />
          {t('seriesIdentification.title')}
          <span data-testid="identification-status" className="rounded-full bg-cyan-400/10 px-2 py-0.5 text-xs text-cyan-200">
            {t(`seriesIdentification.status.${view.status}`)}
          </span>
        </h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggle(!reviewed)}
          className="rounded-lg border border-white/10 px-3 py-1 text-xs text-gray-200 hover:bg-white/5 disabled:opacity-50"
        >
          {reviewed ? t('seriesIdentification.withdrawReviewed') : t('seriesIdentification.markReviewed')}
        </button>
      </div>
      {view.identifications.length === 0 ? (
        <p className="text-xs text-gray-500">{t('seriesIdentification.empty')}</p>
      ) : (
        <ul className="space-y-2">
          {view.identifications.map((c) => (
            <li key={c.source} className="rounded-xl border border-white/5 p-3 text-xs text-gray-300">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-white">{c.source}</span>
                {c.entry_url ? (
                  <a href={c.entry_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-cyan-300 hover:underline">
                    {c.entry_id}<ExternalLink className="h-3 w-3" />
                  </a>
                ) : <span>{c.entry_id}</span>}
                {(c.source_title || c.original_name) && <span className="text-gray-400">{c.source_title || c.original_name}</span>}
              </div>
              <div className="mt-1 text-gray-500">
                {t(c.confirmer === 'agent' ? 'seriesIdentification.confirmer.agent' : 'seriesIdentification.confirmer.human')}
                {' · '}
                {formatDateTime(c.confirmed_at)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
