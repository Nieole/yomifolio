/**
 * 待人工页：列出识别类上报、待复核系列与非识别类备注。每个操作都以服务端返回的条目为准：
 * 条目为空就移出列表，冲突时提示原因并换成服务端的当前条目。
 */

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Loader2 } from 'lucide-react';
import { apiClient, getApiErrorMessage, isAxiosError } from '../api/client';
import type { EvidencePacket, PendingItem, PendingOutcome, PendingPage, SeriesIdentification } from '../api/generated';
import { useI18n } from '../i18n/LocaleProvider';
import { useToast } from '../components/ToastProvider';

const categories = ['ambiguous_candidates', 'uncertain_edition', 'suspected_unlisted', 'needs_recheck', 'challenged_human_identification', 'suspected_misgrouping', 'suspected_duplicate', 'tag_problem'];
const pageSize = 20;

type Translate = ReturnType<typeof useI18n>['t'];

export default function IdentificationPending() {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PendingPage | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    apiClient.get<PendingPage>('/api/identification/pending', { params: { category, page, page_size: pageSize } })
      .then((r) => { if (!cancelled) setData(r.data); })
      .catch(() => { if (!cancelled) showToast(t('identificationPending.loadFailed'), 'error'); });
    return () => { cancelled = true; };
    // 提示回调与语言变化不重读列表。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, page]);

  const replace = useCallback((seriesId: number, next: PendingItem | null | undefined) => {
    setData((prev) => {
      if (!prev) return prev;
      const items = next ? prev.items.map((it) => (it.series_id === seriesId ? next : it)) : prev.items.filter((it) => it.series_id !== seriesId);
      return { ...prev, items, total: prev.total - (prev.items.length - items.length) };
    });
  }, []);

  const act = async (seriesId: number, run: () => Promise<PendingItem | null | undefined | false>, done: string) => {
    setBusy(seriesId);
    try {
      const next = await run();
      if (next !== false) replace(seriesId, next);
      showToast(t(done), 'success');
    } catch (err) {
      const outcome = isAxiosError(err) && err.response?.status === 409 ? (err.response.data as PendingOutcome) : null;
      if (outcome) {
        replace(seriesId, outcome.item);
        showToast(t('identificationPending.conflict', { reason: getApiErrorMessage(err, '') }), 'error');
      } else {
        showToast(getApiErrorMessage(err, t('identificationPending.actionFailed')), 'error');
      }
    } finally {
      setBusy(null);
    }
  };

  const post = (path: string, body: unknown = {}) => async () => (await apiClient.post<PendingOutcome>(path, body)).data.item;
  const pages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-gray-300">
          {t('identificationPending.filter')}
          <select
            aria-label={t('identificationPending.filter')}
            value={category}
            onChange={(e) => { setCategory(e.target.value); setPage(1); }}
            className="rounded-lg border border-gray-700 bg-gray-900 px-2 py-1 text-sm text-white"
          >
            <option value="">{t('identificationPending.filter.all')}</option>
            {categories.map((c) => <option key={c} value={c}>{t(`identificationPending.category.${c}`)}</option>)}
          </select>
        </label>
      </div>
      {!data ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-gray-500" /></div>
      ) : data.items.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-500">{t('identificationPending.empty')}</p>
      ) : (
        <ul className="space-y-4">
          {data.items.map((it) => (
            <PendingCard
              key={it.series_id}
              item={it}
              busy={busy === it.series_id}
              t={t}
              onPick={(source, entry) => act(it.series_id, post(`/api/identification/pending/${it.series_id}/confirm`, { source, entry_id: entry }), 'identificationPending.done.confirm')}
              onExclude={(source, entry) => act(it.series_id, post(`/api/identification/pending/${it.series_id}/exclude`, { source, entry_id: entry }), 'identificationPending.done.exclude')}
              onNotFound={() => act(it.series_id, post(`/api/identification/pending/${it.series_id}/not-found`), 'identificationPending.done.notFound')}
              onCloseNote={(report) => act(it.series_id, post(`/api/identification/notes/${report}/close`), 'identificationPending.done.closeNote')}
              onResearch={(query) => act(it.series_id, async () => { await apiClient.post(`/api/series/${it.series_id}/identification/research`, { query }); return false; }, 'identificationPending.done.research')}
              onReview={() => act(it.series_id, async () => {
                const r = await apiClient.put<SeriesIdentification>(`/api/series/${it.series_id}/identification/owner-review`);
                return r.data.status === 'owner_reviewed' ? null : false;
              }, 'identificationPending.done.reviewed')}
            />
          ))}
        </ul>
      )}
      {data && data.total > pageSize && (
        <div className="flex items-center justify-center gap-3 text-sm text-gray-300">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-gray-700 px-3 py-1 disabled:opacity-40">{t('identificationPending.prev')}</button>
          <span>{t('identificationPending.pageInfo', { page, pages, total: data.total })}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-gray-700 px-3 py-1 disabled:opacity-40">{t('identificationPending.next')}</button>
        </div>
      )}
    </div>
  );
}

type CardProps = {
  item: PendingItem;
  busy: boolean;
  t: Translate;
  onPick: (source: string, entry: string) => void;
  onExclude: (source: string, entry: string) => void;
  onNotFound: () => void;
  onCloseNote: (report: number) => void;
  onResearch: (query: string) => void;
  onReview: () => void;
};

function PendingCard({ item, busy, t, onPick, onExclude, onNotFound, onCloseNote, onResearch, onReview }: CardProps) {
  const [query, setQuery] = useState('');
  const button = 'rounded-lg border border-white/10 px-2.5 py-1 text-xs text-gray-200 hover:bg-white/5 disabled:opacity-50';
  return (
    <li data-testid={`pending-${item.series_id}`} className="rounded-2xl border border-gray-800 bg-gray-950/70 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/series/${item.series_id}`} className="font-semibold text-white hover:underline">{item.title || item.name}</Link>
        <span className="rounded-full bg-cyan-400/10 px-2 py-0.5 text-xs text-cyan-200">{t(`seriesIdentification.status.${item.status}`)}</span>
        {busy && <Loader2 className="h-4 w-4 animate-spin text-gray-500" />}
      </div>
      {item.recheck_reason && <p className="mt-1 text-xs text-amber-300">{t('identificationPending.recheckReason', { reason: item.recheck_reason })}</p>}
      <ul className="mt-2 space-y-1">
        {item.reports.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-300">
            <span className="rounded bg-gray-800 px-1.5 py-0.5 text-xs">{t(`identificationPending.category.${r.category}`)}</span>
            {!r.blocks_identification && <span className="text-xs text-gray-500">{t('identificationPending.note')}</span>}
            <span>{r.reason}</span>
            {!r.blocks_identification && (
              <button type="button" disabled={busy} className={button} onClick={() => onCloseNote(r.id)}>{t('identificationPending.closeNote')}</button>
            )}
          </li>
        ))}
      </ul>
      <Evidence packet={item.evidence} busy={busy} t={t} onPick={onPick} onExclude={onExclude} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('identificationPending.researchPlaceholder')}
          className="rounded-lg border border-gray-700 bg-gray-900 px-2 py-1 text-xs text-white"
        />
        <button type="button" disabled={busy || !query.trim()} className={button} onClick={() => onResearch(query.trim())}>{t('identificationPending.research')}</button>
        {item.identifications.length === 0 && (
          <button type="button" disabled={busy} className={button} onClick={onNotFound}>{t('identificationPending.notFound')}</button>
        )}
        <button type="button" disabled={busy} className={button} onClick={onReview}>{t('identificationPending.markReviewed')}</button>
      </div>
    </li>
  );
}

function Evidence({ packet, busy, t, onPick, onExclude }: { packet?: EvidencePacket; busy: boolean; t: Translate; onPick: CardProps['onPick']; onExclude: CardProps['onExclude'] }) {
  if (!packet) return <p className="mt-2 text-xs text-gray-500">{t('identificationPending.noEvidence')}</p>;
  const button = 'rounded-lg border border-white/10 px-2 py-0.5 text-xs text-gray-200 hover:bg-white/5 disabled:opacity-50';
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs text-gray-500">{t('identificationPending.localClues', { name: packet.local.directory_name, books: packet.local.book_count })}</p>
      {packet.sources.map((s) => (
        <div key={s.source} className="rounded-xl border border-white/5 p-2">
          <div className="text-xs font-medium text-gray-300">{s.source}{s.status !== 'available' && <span className="ml-2 text-gray-500">{t('identificationPending.sourceUnavailable')}</span>}</div>
          {s.status === 'available' && s.candidates.length === 0 && <p className="text-xs text-gray-500">{t('identificationPending.noCandidates')}</p>}
          <ul className="mt-1 space-y-1">
            {s.candidates.map((c) => (
              <li key={c.entry_id} className="flex flex-wrap items-center gap-2 text-xs text-gray-300">
                <span className="text-white">{c.title}</span>
                {c.original_title && <span className="text-gray-400">{c.original_title}</span>}
                {c.authors.length > 0 && <span className="text-gray-400">{c.authors.join(', ')}</span>}
                {c.year ? <span className="text-gray-500">{c.year}</span> : null}
                {c.entry_url && <a href={c.entry_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-cyan-300 hover:underline">{c.entry_id}<ExternalLink className="h-3 w-3" /></a>}
                <span className="text-gray-500">{t('identificationPending.signals', {
                  title: t(c.signals.title_matches ? 'identificationPending.yes' : 'identificationPending.no'), author: c.signals.author_match,
                  volumes: c.signals.source_volumes, books: c.signals.local_books,
                })}</span>
                <button type="button" disabled={busy} className={button} onClick={() => onPick(s.source, c.entry_id)}>{t('identificationPending.pick')}</button>
                <button type="button" disabled={busy} className={button} onClick={() => onExclude(s.source, c.entry_id)}>{t('identificationPending.exclude')}</button>
                {c.summary && <p className="basis-full text-gray-500">{c.summary}</p>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
