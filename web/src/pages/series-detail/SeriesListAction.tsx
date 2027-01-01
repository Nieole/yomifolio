import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import type { ReadingListView, ReadingListItemView, ReadingListSummary } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';

export function SeriesListAction({ seriesId }: { seriesId: number }) {
  const { isAdmin } = useAuth();
  const [name, setName] = useState('');
  const { t } = useI18n();
  const { showToast } = useToast();
  const [lists, setLists] = useState<ReadingListSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useLatestRequest();

  function toggle() {
    if (lists) return setLists(null);
    setBusy(true);
    void request.run(signal => sendJSON<ReadingListSummary[]>('GET', '/api/reading-lists/', { signal }), {
      onSuccess: rows => setLists(rows.filter(row => isAdmin || row.private)),
      onError: err => showToast(getApiErrorMessage(err, t('readingLists.toast.listFailed')), 'error'),
      onSettled: () => setBusy(false),
    });
  }

  function add(id?: number) {
    setBusy(true);
    if (!id) {
      void request.write(signal => sendJSON<ReadingListView>('POST', '/api/reading-lists/', { signal, body: { name, private: true } }), {
        invalidates: { areas: ['reading-lists'] },
        onSuccess: created => {
          setLists(null);
          setName('');
          add(created.id);
        },
        onError: err => {
          setBusy(false);
          showToast(getApiErrorMessage(err, t('readingLists.toast.createFailed')), 'error');
        },
      });
      return;
    }
    void request.write(async signal => {
      const url = `/api/reading-lists/${id}/items`;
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
              {t(list.private ? 'readingLists.private' : 'readingLists.public')} · {list.name}
            </button>
          ))}
          <form className="flex basis-full flex-wrap gap-2" onSubmit={event => {
            event.preventDefault();
            if (!busy && name.trim()) add();
          }}>
            <input className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-950 px-3 py-2" placeholder={t('readingLists.namePlaceholder')} value={name} onChange={event => setName(event.target.value)} />
            <button className="rounded-lg bg-komgaPrimary px-3 py-2 disabled:opacity-50" disabled={!name.trim() || busy}>{t('readingLists.createAdd')}</button>
          </form>
        </div>
      )}
    </>
  );
}
