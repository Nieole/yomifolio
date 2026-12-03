import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { CheckCircle2, Filter, Layers3, Loader2, Pencil, Save, X, XCircle } from 'lucide-react';
import { errorCode, getApiErrorMessage, sendJSON } from '../api/http';
import type { AIGroupingCollectionApplication, AIGroupingCollectionEdit, AIGroupingCollectionView, AIGroupingDecision, AIGroupingReviewApplication, AIGroupingReviewPage, AIGroupingReviewView, AIGroupingSeriesView, AIGroupingStatus } from '../api/generated';
import type { LayoutOutletContext } from '../components/layout/types';
import { useToast } from '../components/ToastProvider';
import { emptyBatchResult, type BatchResult } from '../features/review-queue/batchResult';
import { useReviewQueue, type ReviewMark, type ReviewQueueAdapter } from '../features/review-queue/useReviewQueue';
import { useI18n } from '../i18n/LocaleProvider';
import type { LibraryChange } from '../session/refreshHits';

const PAGE_SIZE = 20;

// 应用审核建出合集，合集页与审核区（待办计数、收件箱）都要刷新；后端推的刷新也是这两个区域。
const REVIEW_APPLIED: LibraryChange = { areas: ['collections', 'reviews'] };

// 单个候选合集应用后只声明合集：审核区的刷新会让收件箱回到第一页，单条裁决要留在原处。
const COLLECTION_CREATED: LibraryChange = { areas: ['collections'] };

interface CollectionDraft {
  name: string;
  description: string;
  seriesIds: number[];
}

interface GroupingFilters {
  libraryId: string;
  status: AIGroupingStatus | '';
}

/**
 * groupingAdapter 是 AI 分组收件箱给审阅队列的 adapter。AI 分组没有批量端点，所以一批只放一条：每条审核单独 POST，
 * 各有各的超时。应用了就改了合集与审核区。
 */
function groupingAdapter(filters: GroupingFilters): ReviewQueueAdapter<AIGroupingReviewView> {
  return {
    fetchPage: (offset, signal) => sendJSON<AIGroupingReviewPage>('GET', '/api/ai-grouping/reviews', {
      query: { library_id: filters.libraryId, status: filters.status, limit: PAGE_SIZE, offset },
      signal,
    }),
    submit: { size: 1, send: (action, [id], signal) => decideReview(action, id, signal), appliedChange: REVIEW_APPLIED },
    isPending: (review) => review.status === 'pending',
  };
}

/**
 * decideReview 提交一条审核的裁决并归桶：全部建成合集算已同意；建了一部分、审核还留着算部分应用；候选的系列都已
 * 删除、什么也没建算跳过；在别处已处理过算已被处理；驳回成功算已拒绝。其余失败抛给队列，算失败。
 */
async function decideReview(action: ReviewMark, id: number, signal: AbortSignal): Promise<BatchResult> {
  const settled = (bucket: 'applied' | 'rejected' | 'partial' | 'skipped' | 'conflict'): BatchResult => ({ ...emptyBatchResult(), [bucket]: [id] });
  try {
    if (action === 'reject') {
      await sendJSON('POST', `/api/ai-grouping/reviews/${id}/reject`, { signal });
      return settled('rejected');
    }
    const outcome = await sendJSON<AIGroupingReviewApplication>('POST', `/api/ai-grouping/reviews/${id}/apply`, { signal });
    return settled(outcome.skipped > 0 ? 'partial' : 'applied');
  } catch (err) {
    switch (errorCode(err)) {
      case 'ai_grouping_series_gone':
        return settled('skipped');
      case 'ai_grouping_not_pending':
        return settled('conflict');
      default:
        throw err;
    }
  }
}

function statusClass(status: AIGroupingStatus) {
  switch (status) {
    case 'applied':
      return 'border-green-400/20 bg-green-500/10 text-green-200';
    case 'rejected':
      return 'border-red-400/20 bg-red-500/10 text-red-200';
    default:
      return 'border-amber-400/20 bg-amber-400/10 text-amber-100';
  }
}

function displaySeriesName(series: AIGroupingSeriesView) {
  return series.title || series.name;
}

interface AIGroupingReviewsProps {
  onReviewChange?: () => void;
}

export default function AIGroupingReviews({ onReviewChange }: AIGroupingReviewsProps = {}) {
  const { t, formatDateTime } = useI18n();
  const { showToast } = useToast();
  const { libraries } = useOutletContext<LayoutOutletContext>();
  const [libraryId, setLibraryId] = useState('0');
  const [status, setStatus] = useState<AIGroupingStatus | ''>('pending');
  const [actingKey, setActingKey] = useState<string | null>(null);
  const [editingDrafts, setEditingDrafts] = useState<Record<number, CollectionDraft>>({});
  const queue = useReviewQueue(groupingAdapter({ libraryId, status }), {
    scope: JSON.stringify([libraryId, status]),
    text: { loadFailed: t('aiGroupingReviews.toast.loadFailed'), actionFailed: t('aiGroupingReviews.toast.actionFailed') },
  });
  const { items, total, loading, loadingMore, hasMore, marked } = queue;
  const activeReview = queue.active;
  const markedCount = marked.apply + marked.reject;
  const actionFailed = (err: unknown) => showToast(getApiErrorMessage(err, t('aiGroupingReviews.toast.actionFailed')), 'error');

  const runMarkedActions = async () => {
    if (await queue.execute()) onReviewChange?.();
  };

  const cancelEdit = (collectionID: number) => {
    setEditingDrafts((current) => {
      const next = { ...current };
      delete next[collectionID];
      return next;
    });
  };

  // 单个候选合集的裁决与保存都经队列：答复里的权威内容就地换进这条审核，收件箱不回到第一页。
  const runCollectionAction = async (review: AIGroupingReviewView, collection: AIGroupingCollectionView, action: ReviewMark) => {
    if (review.status !== 'pending' || collection.status !== 'pending') return;
    setActingKey(`collection:${collection.id}:${action}`);
    await queue.writeItem(
      review.id,
      (signal) => sendJSON<AIGroupingCollectionApplication | AIGroupingDecision>('POST', `/api/ai-grouping/reviews/${review.id}/collections/${collection.id}/${action}`, { signal }),
      {
        // 两种裁决都答同一事务里读回的整条审核，照它显示，不自己推算。
        replace: (_current, outcome) => outcome.review,
        invalidates: (outcome) => ('created_collection_id' in outcome ? COLLECTION_CREATED : null),
        onSuccess: (outcome) => {
          showToast('created_collection_id' in outcome
            ? t('aiGroupingReviews.toast.collectionApplied', { id: outcome.created_collection_id })
            : t('aiGroupingReviews.toast.collectionRejected'));
          cancelEdit(collection.id);
          onReviewChange?.();
        },
        onError: actionFailed,
      },
    );
    setActingKey(null);
  };

  const startEdit = (collection: AIGroupingCollectionView) => {
    setEditingDrafts((current) => ({
      ...current,
      [collection.id]: {
        name: collection.name,
        description: collection.description,
        seriesIds: collection.series_ids,
      },
    }));
  };

  const updateDraft = (collectionID: number, patch: Partial<CollectionDraft>) => {
    setEditingDrafts((current) => ({
      ...current,
      [collectionID]: {
        ...current[collectionID],
        ...patch,
      },
    }));
  };

  const saveDraft = async (review: AIGroupingReviewView, collection: AIGroupingCollectionView) => {
    const draft = editingDrafts[collection.id];
    if (!draft || !draft.name.trim() || draft.seriesIds.length === 0) return;
    setActingKey(`collection:${collection.id}:save`);
    await queue.writeItem(
      review.id,
      (signal) => sendJSON<AIGroupingCollectionView>('PUT', `/api/ai-grouping/reviews/${review.id}/collections/${collection.id}`, {
        body: { name: draft.name, description: draft.description, series_ids: draft.seriesIds } satisfies AIGroupingCollectionEdit,
        signal,
      }),
      {
        // 保存只答改过的那条候选，把它换进审核里。
        replace: (current, saved) => ({ ...current, collections: current.collections.map((item) => (item.id === saved.id ? saved : item)) }),
        onSuccess: () => {
          showToast(t('aiGroupingReviews.toast.collectionUpdated'));
          cancelEdit(collection.id);
        },
        onError: actionFailed,
      },
    );
    setActingKey(null);
  };

  const toggleDraftSeries = (collectionID: number, seriesID: number) => {
    const draft = editingDrafts[collectionID];
    if (!draft) return;
    const exists = draft.seriesIds.includes(seriesID);
    updateDraft(collectionID, {
      seriesIds: exists ? draft.seriesIds.filter((id) => id !== seriesID) : [...draft.seriesIds, seriesID],
    });
  };

  return (
    <div>
      <div className="mb-6 grid gap-3 rounded-2xl border border-white/10 bg-komgaSurface/70 p-4 backdrop-blur-sm md:grid-cols-[1fr_180px_auto]">
        <select value={libraryId} onChange={(event) => setLibraryId(event.target.value)} className="rounded-xl border border-white/10 bg-gray-950 px-3 py-2.5 text-sm text-white outline-hidden focus:border-komgaPrimary">
          <option value="0">{t('aiGroupingReviews.allLibraries')}</option>
          {libraries.map((library) => (
            <option key={library.id} value={library.id}>{library.name}</option>
          ))}
        </select>
        <select value={status} onChange={(event) => setStatus(event.target.value as AIGroupingStatus | '')} className="rounded-xl border border-white/10 bg-gray-950 px-3 py-2.5 text-sm text-white outline-hidden focus:border-komgaPrimary">
          <option value="pending">{t('aiGroupingReviews.status.pending')}</option>
          <option value="applied">{t('aiGroupingReviews.status.applied')}</option>
          <option value="rejected">{t('aiGroupingReviews.status.rejected')}</option>
          <option value="">{t('aiGroupingReviews.status.all')}</option>
        </select>
        <button onClick={queue.reload} className="inline-flex items-center justify-center gap-2 rounded-xl bg-komgaPrimary px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-komgaPrimary/20 hover:bg-komgaPrimaryHover">
          <Filter className="h-4 w-4" />
          {t('common.search')}
        </button>
      </div>

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-white/10 bg-gray-950/45 p-4 md:flex-row md:items-center md:justify-between select-none">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-gray-500">{t('reviewInbox.loadedSummary', { loaded: items.length, total })}</span>
          {markedCount > 0 && (
            <span className="text-xs text-gray-500">{t('reviewInbox.markedSummary', { apply: marked.apply, reject: marked.reject })}</span>
          )}
        </div>
        {markedCount > 0 && (
          <button onClick={queue.clearMarks} className="self-start rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/10 md:self-auto">
            {t('reviewInbox.clearMarks')}
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-white/10 bg-gray-950/40 text-gray-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-komgaPrimary" />
          {t('common.loading')}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-gray-950/40 p-12 text-center text-gray-500">
          {t('aiGroupingReviews.empty')}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(280px,30%)_1fr]">
          {/* 左：高密度 review 列表 */}
          <div className="rounded-2xl border border-white/10 bg-gray-950/40 overflow-hidden">
            <ul ref={queue.scrollRootRef} className="max-h-[70vh] overflow-y-auto divide-y divide-white/5">
              {items.map((review) => {
                const isActive = activeReview?.id === review.id;
                const mark = queue.markOf(review.id);
                const markable = review.status === 'pending';
                return (
                  <li key={review.id}>
                    <button
                      type="button"
                      onClick={() => queue.select(review.id)}
                      className={`flex w-full items-start gap-3 border-l-2 px-3 py-2.5 text-left transition-colors ${mark === 'apply' ? 'border-emerald-400' : mark === 'reject' ? 'border-red-400' : 'border-transparent'} ${isActive ? 'bg-komgaPrimary/15 ring-1 ring-inset ring-komgaPrimary/40' : 'hover:bg-white/5'}`}
                    >
                      <span className="flex shrink-0 flex-col gap-1" onClick={(event) => event.stopPropagation()}>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={() => queue.mark(review, 'apply')}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${mark === 'apply' ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200' : markable ? 'border-white/10 bg-white/5 text-gray-500 hover:text-emerald-200' : 'border-white/5 bg-white/3 text-gray-700'}`}
                          title={t('reviewInbox.markApply')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={() => queue.mark(review, 'reject')}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${mark === 'reject' ? 'border-red-400/50 bg-red-500/20 text-red-200' : markable ? 'border-white/10 bg-white/5 text-gray-500 hover:text-red-200' : 'border-white/5 bg-white/3 text-gray-700'}`}
                          title={t('reviewInbox.markReject')}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className={`truncate text-sm font-medium ${isActive ? 'text-white' : 'text-gray-200'}`}>
                            {t('aiGroupingReviews.reviewTitle', { id: review.id })}
                          </p>
                          <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${statusClass(review.status)}`}>
                            {t(`aiGroupingReviews.status.${review.status}`)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-gray-500">
                          <span className="truncate">{review.library_name}</span>
                          <span className="shrink-0 text-cyan-300/80">{review.provider || '—'}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                          <span className="rounded-sm bg-amber-500/15 px-1.5 py-0.5 text-amber-300">{t('aiGroupingReviews.collectionsBadge', { count: review.collection_count })}</span>
                          <span className="rounded-sm bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">{t('aiGroupingReviews.candidatesBadge', { count: review.candidate_count })}</span>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
              <li ref={queue.sentinelRef} className="flex min-h-12 items-center justify-center px-3 py-3 text-xs text-gray-500">
                {loadingMore ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-komgaPrimary" />
                    {t('reviewInbox.loadingMore')}
                  </>
                ) : hasMore ? (
                  t('reviewInbox.scrollForMore')
                ) : (
                  t('reviewInbox.allLoaded', { total })
                )}
              </li>
            </ul>
          </div>

          {/* 右：当前 review 的详情 */}
          <div className="rounded-2xl border border-white/10 bg-komgaSurface/70 p-4">
            {activeReview ? (
              <article>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between border-b border-white/10 pb-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${statusClass(activeReview.status)}`}>{t(`aiGroupingReviews.status.${activeReview.status}`)}</span>
                      <span className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-gray-300">{activeReview.library_name}</span>
                      <span className="rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-2 py-1 text-xs text-cyan-200">{activeReview.provider || t('common.none')}</span>
                      <span className="text-xs text-gray-500">{formatDateTime(activeReview.created_at)}</span>
                    </div>
                    <h2 className="mt-3 text-xl font-semibold text-white">{t('aiGroupingReviews.reviewTitle', { id: activeReview.id })}</h2>
                    <p className="mt-2 text-sm text-gray-400">{t('aiGroupingReviews.reviewSummary', { candidates: activeReview.candidate_count, collections: activeReview.collection_count })}</p>
                  </div>
                  {activeReview.status === 'pending' && (
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => queue.mark(activeReview, 'reject')} className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium disabled:opacity-40 ${queue.markOf(activeReview.id) === 'reject' ? 'border-red-400/50 bg-red-500/20 text-red-100' : 'border-red-400/20 bg-red-500/10 text-red-200 hover:bg-red-500/15'}`}>
                        <XCircle className="h-4 w-4" />
                        {t('reviewInbox.markReject')}
                      </button>
                      <button onClick={() => queue.mark(activeReview, 'apply')} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 ${queue.markOf(activeReview.id) === 'apply' ? 'bg-emerald-500' : 'bg-komgaPrimary hover:bg-komgaPrimaryHover'}`}>
                        <CheckCircle2 className="h-4 w-4" />
                        {t('reviewInbox.markApply')}
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-4 grid gap-3 xl:grid-cols-2">
                  {activeReview.collections.map((collection) => {
                    const draft = editingDrafts[collection.id];
                    const editable = activeReview.status === 'pending' && collection.status === 'pending';
                    return (
                      <section key={collection.id} className="rounded-xl border border-white/10 bg-gray-950/60 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <Layers3 className="h-4 w-4 shrink-0 text-amber-500" />
                              {draft ? (
                                <input value={draft.name} onChange={(event) => updateDraft(collection.id, { name: event.target.value })} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-sm font-semibold text-white outline-hidden focus:border-komgaPrimary" />
                              ) : (
                                <h3 className="truncate text-base font-semibold text-white">{collection.name}</h3>
                              )}
                            </div>
                            {draft ? (
                              <textarea value={draft.description} onChange={(event) => updateDraft(collection.id, { description: event.target.value })} rows={2} className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-gray-200 outline-hidden focus:border-komgaPrimary" />
                            ) : (
                              collection.description && <p className="mt-2 text-sm leading-6 text-gray-400">{collection.description}</p>
                            )}
                          </div>
                          <span className={`shrink-0 rounded-full border px-2 py-1 text-[11px] ${statusClass(collection.status)}`}>{t(`aiGroupingReviews.status.${collection.status}`)}</span>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {collection.series.map((series) => {
                            if (draft) {
                              const selected = draft.seriesIds.includes(series.id);
                              return (
                                <button key={series.id} type="button" onClick={() => toggleDraftSeries(collection.id, series.id)} className={`max-w-full rounded-lg border px-2.5 py-1 text-xs transition-colors ${selected ? 'border-komgaPrimary/50 bg-komgaPrimary/15 text-white' : 'border-white/10 bg-white/5 text-gray-500'}`}>
                                  <span className="inline-block max-w-[220px] truncate align-bottom">{displaySeriesName(series)}</span>
                                </button>
                              );
                            }
                            return (
                              <Link key={series.id} to={`/series/${series.id}`} className="max-w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-gray-200 hover:border-komgaPrimary/50 hover:text-white">
                                <span className="inline-block max-w-[220px] truncate align-bottom">{displaySeriesName(series)}</span>
                              </Link>
                            );
                          })}
                          {collection.series.length === 0 && <span className="text-xs text-gray-500">{t('aiGroupingReviews.noSeries')}</span>}
                        </div>
                        {collection.created_collection_id && (
                          <p className="mt-3 text-xs text-green-200">{t('aiGroupingReviews.createdCollection', { id: collection.created_collection_id })}</p>
                        )}
                        {editable && (
                          <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-white/10 pt-3">
                            {draft ? (
                              <>
                                <button onClick={() => cancelEdit(collection.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/10">
                                  <X className="h-3.5 w-3.5" />
                                  {t('modal.cancel')}
                                </button>
                                <button onClick={() => saveDraft(activeReview, collection)} disabled={actingKey === `collection:${collection.id}:save` || !draft.name.trim() || draft.seriesIds.length === 0} className="inline-flex items-center gap-1.5 rounded-lg bg-komgaPrimary px-3 py-1.5 text-xs font-semibold text-white hover:bg-komgaPrimaryHover disabled:opacity-40">
                                  {actingKey === `collection:${collection.id}:save` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                                  {t('aiGroupingReviews.save')}
                                </button>
                              </>
                            ) : (
                              <>
                                <button onClick={() => startEdit(collection)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/10">
                                  <Pencil className="h-3.5 w-3.5" />
                                  {t('aiGroupingReviews.edit')}
                                </button>
                                <button onClick={() => runCollectionAction(activeReview, collection, 'reject')} disabled={actingKey === `collection:${collection.id}:reject`} className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-1.5 text-xs text-red-200 hover:bg-red-500/15 disabled:opacity-40">
                                  {actingKey === `collection:${collection.id}:reject` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                                  {t('aiGroupingReviews.rejectCollection')}
                                </button>
                                <button onClick={() => runCollectionAction(activeReview, collection, 'apply')} disabled={actingKey === `collection:${collection.id}:apply`} className="inline-flex items-center gap-1.5 rounded-lg bg-komgaPrimary px-3 py-1.5 text-xs font-semibold text-white hover:bg-komgaPrimaryHover disabled:opacity-40">
                                  {actingKey === `collection:${collection.id}:apply` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                  {t('aiGroupingReviews.applyCollection')}
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              </article>
            ) : (
              <div className="flex min-h-[320px] items-center justify-center text-sm text-gray-500">
                {t('aiGroupingReviews.detail.empty')}
              </div>
            )}
          </div>
        </div>
      )}

      {markedCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-gray-900/90 backdrop-blur-xl border border-white/10 rounded-2xl px-6 py-4 shadow-[0_20px_50px_rgba(0,0,0,0.6)] flex flex-col sm:flex-row items-center gap-4 animate-in slide-in-from-bottom duration-300 select-none">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white">
              {t('reviewInbox.markedSummary', { apply: marked.apply, reject: marked.reject })}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={queue.clearMarks} disabled={queue.executing} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-gray-200 hover:bg-white/10 transition-all active:scale-95">
              {t('reviewInbox.clearMarks')}
            </button>
            <button onClick={runMarkedActions} disabled={queue.executing} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-komgaPrimary px-5 py-2 text-xs font-semibold text-white hover:bg-komgaPrimaryHover shadow-lg shadow-komgaPrimary/20 transition-all active:scale-95">
              {queue.executing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {t('reviewInbox.applyMarked')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
