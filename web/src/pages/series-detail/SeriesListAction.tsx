import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ReadingListItemView, ReadingListSummary } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';

export function SeriesListAction({ seriesId }: { seriesId: number }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [lists, setLists] = useState<ReadingListSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useLatestRequest();

  function toggle() {
    if (lists) return setLists(null);
    setBusy(true);
    void request.run(signal => sendJSON<ReadingListSummary[]>('GET', '/api/reading-lists/', { signal }), {
      onSuccess: setLists,
      onError: err => showToast(getApiErrorMessage(err, t('readingLists.toast.listFailed')), 'error'),
      onSettled: () => setBusy(false),
    });
  }

  function add(id: number) {
    const url = `/api/reading-lists/${id}/items`;
    setBusy(true);
    void request.write(async signal => {
      // 重复提交会覆盖已有备注。
      const items = await sendJSON<ReadingListItemView[]>('GET', url, { signal });
      if (items.some(item => item.series_id === seriesId)) return 'series.header.inList';
      await sendJSON('POST', url, { signal, body: { series_id: seriesId } });
      return 'series.header.listAdded';
    }, {
      invalidates: { areas: ['reading-lists'] },
      onSuccess: key => {
        setLists(null);
        showToast(t(key), 'success');
      },
      onError: err => showToast(getApiErrorMessage(err, t('readingLists.toast.addFailed')), 'error'),
      onSettled: () => setBusy(false),
    });
  }

  return (
    <>
      <button className="rounded-xl bg-white/10 px-3 py-2 text-sm text-white" disabled={busy} aria-expanded={!!lists} onClick={toggle}>
        {t('series.header.addList')}
      </button>
      {lists && (
        <div className="flex max-h-52 basis-full flex-wrap gap-2 overflow-auto rounded-xl bg-gray-950/70 p-3 text-sm text-white">
          {lists.map(list => (
            <button key={list.id} disabled={busy} onClick={() => add(list.id)} className="rounded-lg bg-white/10 px-3 py-2 hover:bg-white/20 [overflow-wrap:anywhere]">
              {list.name}
            </button>
          ))}
          {!lists.length && <Link to="/reading-lists" className="text-komgaPrimary">{t('readingLists.create')}</Link>}
        </div>
      )}
    </>
  );
}
