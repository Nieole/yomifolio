import { useBrowseEntry } from '../session/BrowseHistoryProvider';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getApiErrorMessage, sendJSON } from '../api/http';
import { useLatestRequest, type Load, type WriteHandlers } from '../hooks/useLatestRequest';
import type { LibraryChange } from '../session/refreshHits';
import { ArrowDown, ArrowUp, BookOpen, ListOrdered, Pencil, Play, Plus, Search, Trash2, X } from 'lucide-react';
import { ModalShell } from '../components/ui/ModalShell';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { modalGhostButtonClass, modalInputClass, modalPrimaryButtonClass, modalTextareaClass } from '../components/ui/modalStyles';
import { useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n/LocaleProvider';
import { useToast } from '../components/ToastProvider';
import type { ReadingListItemView, ReadingListSummary, ReadingListView, SearchHit, SearchResult } from '../api/generated';

// 清单的增删改与成员增删改动阅读清单区域：左栏订阅它，重取换掉选中项对象，右栏随之重取。
const READING_LISTS_CHANGED: LibraryChange = { areas: ['reading-lists'] };

export default function ReadingLists() {
  const { t } = useI18n();
  const { showToast } = useToast();
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const entry = useBrowseEntry();
  const [lists, setLists] = useState<ReadingListSummary[]>([]);
  const [selected, setSelected] = useState<ReadingListView | null>(null);
  useEffect(() => { if (entry && selected) entry.readingList = selected.id; }, [entry, selected]);
  const [items, setItems] = useState<ReadingListItemView[]>([]);
  const [itemsResult, setItemsResult] = useState<{ list: ReadingListView; error?: string } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [privateList, setPrivateList] = useState(true);
  const [editingNote, setEditingNote] = useState<ReadingListItemView | null>(null);
  const [note, setNote] = useState('');
  const editable = selected?.private || isAdmin;
  const [showEdit, setShowEdit] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ReadingListView | null>(null);
  const [seriesQuery, setSeriesQuery] = useState('');
  const [seriesResults, setSeriesResults] = useState<SearchHit[]>([]);
  const [listProgress, setListProgress] = useState<Record<number, { read: number; total: number }>>({});
  // 阅读清单区域刷新时重取左栏；重取换掉了选中项对象，右栏随之重取。
  const listsRequest = useLatestRequest({ refresh: { area: 'reading-lists' }, onRefresh: () => { void loadLists(); } });
  // 右栏的取数与页面上的写都挂在选中清单的作用域上：切清单之后，上一个清单迟到的成员不落到界面上，
  // 迟到的写不再改界面、不再提示，声明的失效照发。
  const itemsRequest = useLatestRequest({ scope: selected?.id });
  // 系列搜索被新输入打断的静默放弃，超时与其他失败按失败提示。
  const searchRequest = useLatestRequest();

  const loadLists = useCallback(() => {
    setLoading(true);
    return listsRequest.run(
      (signal) => sendJSON<ReadingListSummary[]>('GET', '/api/reading-lists/', { signal }),
      {
        onSuccess: (next) => {
          setListError(null);
          setLists(next);
          setSelected((current) => next.find((item) => item.id === (current?.id ?? entry?.readingList)) || next[0] || null);
        },
        onError: (error) => setListError(getApiErrorMessage(error, t('readingLists.toast.listFailed'))),
        onSettled: () => setLoading(false),
      },
    );
  }, [entry, listsRequest, t]);

  useEffect(() => {
    queueMicrotask(() => { void loadLists(); });
  }, [loadLists]);

  const loadItems = useCallback(() => {
    if (!selected) {
      itemsRequest.invalidate();
      queueMicrotask(() => setItems([]));
      return;
    }
    // 切清单先清空右栏，只收最新一次的响应：留着上一个清单的系列、标题却是新清单的，用户分辨不出来。
    setItemsResult(null);
    setItems([]);
    void itemsRequest.run(
      (signal) => sendJSON<ReadingListItemView[]>('GET', `/api/reading-lists/${selected.id}/items`, { signal }),
      {
        onSuccess: (next) => {
          setItemsResult({ list: selected });
          setItems(next);
          const aggregate = next.reduce(
            (acc, item) => {
              acc.read += item.read_books || 0;
              acc.total += item.total_books || item.book_count || 0;
              return acc;
            },
            { read: 0, total: 0 },
          );
          setListProgress((prev) => ({ ...prev, [selected.id]: aggregate }));
        },
        onError: (error) => setItemsResult({ list: selected, error: getApiErrorMessage(error, t('readingLists.toast.loadFailed')) }),
      },
    );
  }, [selected, itemsRequest, t]);

  useEffect(loadItems, [loadItems]);

  useEffect(() => {
    const term = seriesQuery.trim();
    if (!term) {
      searchRequest.invalidate();
      queueMicrotask(() => setSeriesResults([]));
      return;
    }
    void searchRequest.run(
      (signal) => sendJSON<SearchResult>('GET', '/api/search', { query: { q: term, target: 'series' }, signal }),
      {
        onSuccess: (data) => setSeriesResults(data.hits),
        onError: (error) => {
          setSeriesResults([]);
          showToast(getApiErrorMessage(error, t('readingLists.toast.searchFailed')), 'error');
        },
      },
    );
  }, [seriesQuery, searchRequest, showToast, t]);

  const openCreate = () => {
    setName('');
    setDescription('');
    setPrivateList(true);
    setShowCreate(true);
  };

  const openEdit = () => {
    if (!selected) return;
    setName(selected.name);
    setDescription(selected.description || '');
    setShowEdit(true);
  };

  // write 发一次清单页的写，失败按 fallbackKey 提示；handlers 照写动词，onError 在提示之前调用。
  const write = <T,>(load: Load<T>, fallbackKey: string, handlers: WriteHandlers<T> = {}) => {
    void itemsRequest.write(load, {
      ...handlers,
      onError: (error) => {
        handlers.onError?.(error);
        showToast(getApiErrorMessage(error, t(fallbackKey)), 'error');
      },
    });
  };

  const saveCreate = () => {
    if (!name.trim()) return;
    write((signal) => sendJSON<ReadingListView>('POST', '/api/reading-lists/', { body: { name, description, private: privateList }, signal }), 'readingLists.toast.createFailed', {
      invalidates: READING_LISTS_CHANGED,
      onSuccess: (created) => {
        setShowCreate(false);
        setSelected(created);
      },
    });
  };

  const saveNote = () => {
    if (!editingNote || editingNote.reading_list_id !== selected?.id) return;
    const body = { series_id: editingNote.series_id, note };
    write((signal) => sendJSON('POST', `/api/reading-lists/${selected.id}/items`, { body, signal }), 'readingLists.toast.updateFailed', {
      invalidates: READING_LISTS_CHANGED,
      onSuccess: () => setEditingNote(null),
    });
  };

  const saveEdit = () => {
    if (!selected || !name.trim()) return;
    write((signal) => sendJSON<ReadingListView>('PUT', `/api/reading-lists/${selected.id}`, { body: { name, description }, signal }), 'readingLists.toast.updateFailed', {
      invalidates: READING_LISTS_CHANGED,
      onSuccess: (saved) => {
        setShowEdit(false);
        setSelected(saved);
      },
    });
  };

  const deleteList = () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    write((signal) => sendJSON('DELETE', `/api/reading-lists/${target.id}`, { signal }), 'readingLists.toast.deleteFailed', {
      invalidates: READING_LISTS_CHANGED,
      onSuccess: () => {
        setSelected((current) => (current?.id === target.id ? null : current));
        setPendingDelete(null);
      },
    });
  };

  // 加入之后由失效重取左栏，选中项对象随之换掉，右栏跟着重取。
  const addSeries = (hit: SearchHit) => {
    if (!selected) return;
    const id = Number((hit.id || hit.fields?.id || '').replace('s_', ''));
    if (!id) return;
    if (items.some(item => item.series_id === id)) {
      showToast(t('series.header.inList'), 'success');
      return;
    }
    write((signal) => sendJSON('POST', `/api/reading-lists/${selected.id}/items`, { body: { series_id: id }, signal }), 'readingLists.toast.addFailed', {
      invalidates: READING_LISTS_CHANGED,
      onSuccess: () => {
        setSeriesQuery('');
        setSeriesResults([]);
      },
    });
  };

  // 后端对「条目不在这个清单里」返回 404，所以这里不能再无条件把它从列表里划掉：
  // 划掉再刷新它又回来，正是要修的那种「时灵时不灵」。失败时留在原位并报错。
  const removeItem = (item: ReadingListItemView) => {
    if (!selected) return;
    write((signal) => sendJSON('DELETE', `/api/reading-lists/${selected.id}/items/${item.id}`, { signal }), 'readingLists.toast.removeFailed', {
      invalidates: READING_LISTS_CHANGED,
      onSuccess: () => setItems((prev) => prev.filter((entry) => entry.id !== item.id)),
    });
  };

  // 乐观换位后若后端整批回滚（列表里混进了别的清单的条目），必须把顺序退回去，
  // 否则界面显示的是一个没存下来的排序。换位不改清单摘要，不声明失效。
  const reorder = (index: number, direction: -1 | 1) => {
    if (!selected) return;
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= items.length) return;
    const previous = items;
    const next = [...items];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    setItems(next);
    write((signal) => sendJSON('POST', `/api/reading-lists/${selected.id}/items/reorder`, { body: { item_ids: next.map((item) => item.id) }, signal }), 'readingLists.toast.reorderFailed', {
      onError: () => setItems(previous),
    });
  };

  if (loading) {
    return <div className="flex min-h-[60vh] items-center justify-center text-gray-500">{t('common.loading')}</div>;
  }

  function failure(message: string, retry: () => void) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-red-300 [overflow-wrap:anywhere]">
        <span>{message}</span>
        <button onClick={retry} className="rounded-lg border border-gray-700 px-4 py-2 text-white">{t('common.retry')}</button>
      </div>
    );
  }

  if (listError !== null) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-white">{t('readingLists.title')}</h1>
        {failure(listError, loadLists)}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ListOrdered className="h-7 w-7 shrink-0 text-komgaPrimary" />
          <h1 className="text-2xl font-bold tracking-tight text-white">{t('readingLists.title')}</h1>
        </div>
        <button onClick={openCreate} className="flex shrink-0 items-center gap-2 rounded-lg bg-komgaPrimary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-komgaPrimaryHover">
            <Plus className="h-4 w-4" />
            {t('readingLists.create')}
        </button>
      </div>

      <p className="mb-6 mt-2 text-sm text-gray-500">{t('readingLists.subtitle')}</p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <aside className="space-y-2">
          {lists.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-800 bg-gray-950/40 p-8 text-center text-gray-500">
              <ListOrdered className="mx-auto mb-3 h-10 w-10 opacity-40" />
              <p className="text-sm">{t('readingLists.empty')}</p>
            </div>
          ) : lists.map((list) => {
            const progress = listProgress[list.id];
            const total = progress?.total ?? 0;
            const read = progress?.read ?? 0;
            const percent = total > 0 ? Math.round((read / total) * 100) : 0;
            return (
              <button
                key={list.id}
                onClick={() => setSelected(list)}
                className={`w-full rounded-xl border p-4 text-left transition ${selected?.id === list.id ? 'border-komgaPrimary/50 bg-komgaPrimary/10' : 'border-gray-800 bg-komgaSurface hover:border-gray-700'}`}
              >
                <div className="mb-1 text-xs text-gray-400">{t(list.private ? 'readingLists.private' : 'readingLists.public')}</div>
                <div className="font-medium text-white [overflow-wrap:anywhere]">{list.name}</div>
                <div className="mt-1 text-xs text-gray-500">{t('readingLists.itemCount', { count: list.item_count })}</div>
                {selected?.id === list.id && total > 0 && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[10px] text-gray-500">
                      <span>{t('readingLists.progressLabel', { read, total })}</span>
                      <span>{percent}%</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-900">
                      <div className="h-full bg-komgaPrimary transition-all" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </aside>

        <section className="lg:col-span-2">
          {selected ? (
            <div className="space-y-5">
              <div className="rounded-2xl border border-gray-800 bg-komgaSurface p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="mb-1 text-xs text-gray-400">{t(selected.private ? 'readingLists.onlyMe' : 'readingLists.shared')}</p>
                    <h2 className="text-xl font-semibold text-white [overflow-wrap:anywhere]">{selected.name}</h2>
                    {selected.description && <p className="mt-1 text-sm text-gray-500">{selected.description}</p>}
                  </div>
                  {editable && (
                    <div className="flex gap-2">
                      <button onClick={openEdit} className="rounded-lg border border-gray-700 p-2 text-gray-300 hover:text-white" title={t('common.edit')}>
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button onClick={() => setPendingDelete(selected)} className="rounded-lg border border-red-900/50 p-2 text-red-300 hover:bg-red-950/40" title={t('common.delete')}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                {editable && (
                <div className="relative mt-5">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-500" />
                  <input
                    value={seriesQuery}
                    onChange={(event) => setSeriesQuery(event.target.value)}
                    data-page-search
                    placeholder={t('readingLists.searchPlaceholder')}
                    className="w-full rounded-lg border border-gray-800 bg-gray-950 py-2 pl-9 pr-3 text-sm text-white outline-hidden focus:border-komgaPrimary/60"
                  />
                  {seriesResults.length > 0 && (
                    <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-xl border border-gray-800 bg-gray-950 shadow-xl">
                      {seriesResults.map((hit) => (
                        <button key={hit.id} onClick={() => addSeries(hit)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm text-gray-200 hover:bg-gray-900">
                          <span>{hit.fields?.title || hit.fields?.series_name || hit.id}</span>
                          <Plus className="h-4 w-4 text-komgaPrimary" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                )}
              </div>

              {itemsResult?.list !== selected ? (
                <p role="status" className="text-gray-400">{t('common.loading')}</p>
              ) : itemsResult.error ? failure(itemsResult.error, loadItems) : items.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-800 bg-gray-950/30 p-12 text-center text-gray-500">
                  <BookOpen className="mx-auto mb-3 h-10 w-10 opacity-40" />
                  <p>{t('readingLists.noItems')}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {items.map((item, index) => {
                    const title = item.series_title || item.series_name;
                    const total = item.total_books || item.book_count || 0;
                    const read = item.read_books || 0;
                    const percent = total > 0 ? Math.round((read / total) * 100) : 0;
                    return (
                      <div key={item.id} className="flex gap-4 rounded-2xl border border-gray-800 bg-komgaSurface p-3">
                        <div className="h-24 w-16 shrink-0 overflow-hidden rounded-lg bg-gray-900">
                          {item.cover_path ? <img src={`/api/thumbnails/${item.cover_path}`} alt={title} className="h-full w-full object-cover" loading="lazy" /> : <BookOpen className="m-5 h-6 w-6 text-gray-700" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <button onClick={() => navigate(`/series/${item.series_id}`)} className="max-w-full truncate text-left font-medium text-white hover:text-komgaPrimary">{title}</button>
                          <p className="mt-1 text-xs text-gray-500">{t('common.books', { count: item.book_count })}</p>
                          {total > 0 && (
                            <div className="mt-2">
                              <div className="flex items-center justify-between text-[10px] text-gray-500">
                                <span>{t('readingLists.progressLabel', { read, total })}</span>
                                <span>{percent}%</span>
                              </div>
                              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-900">
                                <div className={`h-full transition-all ${percent >= 100 ? 'bg-emerald-500' : 'bg-komgaPrimary'}`} style={{ width: `${percent}%` }} />
                              </div>
                            </div>
                          )}
                          {item.note && <p className="mt-2 whitespace-pre-wrap text-xs text-gray-400 [overflow-wrap:anywhere]">{item.note}</p>}
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button disabled={!item.next_book_id} onClick={() => navigate(`/reader/${item.next_book_id}`)} className="inline-flex items-center gap-1 rounded-lg bg-komgaPrimary px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:bg-gray-800 disabled:text-gray-500">
                              <Play className="h-3 w-3" />
                              {t('readingLists.readNext')}
                            </button>
                            {editable && (
                              <>
                                <button aria-label={t('readingLists.up')} onClick={() => reorder(index, -1)} disabled={index === 0} className="rounded-lg border border-gray-800 p-1.5 text-gray-400 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                                <button aria-label={t('readingLists.down')} onClick={() => reorder(index, 1)} disabled={index === items.length - 1} className="rounded-lg border border-gray-800 p-1.5 text-gray-400 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                                <button aria-label={t('readingLists.remove')} onClick={() => removeItem(item)} className="rounded-lg border border-red-900/50 p-1.5 text-red-300"><X className="h-3.5 w-3.5" /></button>
                                <button onClick={() => { setNote(item.note); setEditingNote(item); }} className="rounded-lg border border-gray-800 px-2 py-1 text-xs text-gray-300">{t('readingLists.note')}</button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : lists.length > 0 && (
            <div className="flex min-h-[40vh] items-center justify-center rounded-2xl border border-gray-800 p-4 text-center text-gray-500">{t('readingLists.pickLeft')}</div>
          )}
        </section>
      </div>

      <ModalShell
        open={showCreate || showEdit}
        onClose={() => { setShowCreate(false); setShowEdit(false); }}
        title={showEdit ? t('readingLists.editTitle') : t('readingLists.createTitle')}
        description={t('readingLists.formDescription')}
        icon={<ListOrdered className="h-5 w-5" />}
        size="compact"
        footer={
          <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
            <button onClick={() => { setShowCreate(false); setShowEdit(false); }} className={modalGhostButtonClass}>{t('modal.cancel')}</button>
            <button onClick={showEdit ? saveEdit : saveCreate} className={modalPrimaryButtonClass}>{showEdit ? t('common.save') : t('common.create')}</button>
          </div>
        }
      >
        <div className="space-y-4">
          {showCreate && (isAdmin ? (
            <select className={modalInputClass} value={privateList ? 'private' : 'public'} aria-label={t('readingLists.title')} onChange={event => setPrivateList(event.target.value === 'private')}>
              <option value="private">{t('readingLists.private')} · {t('readingLists.onlyMe')}</option>
              <option value="public">{t('readingLists.public')} · {t('readingLists.shared')}</option>
            </select>
          ) : <p className="text-sm text-gray-300">{t('readingLists.private')} · {t('readingLists.onlyMe')}</p>)}
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('readingLists.namePlaceholder')} className={modalInputClass} autoFocus />
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t('readingLists.descriptionPlaceholder')} rows={4} className={modalTextareaClass} />
        </div>
      </ModalShell>

      <ModalShell
        open={!!editingNote}
        onClose={() => setEditingNote(null)}
        title={t('readingLists.note')}
        description={editingNote?.series_title || editingNote?.series_name}
        size="compact"
        footer={
          <div className="flex justify-end gap-3">
            <button onClick={() => setEditingNote(null)} className={modalGhostButtonClass}>{t('modal.cancel')}</button>
            <button onClick={saveNote} className={modalPrimaryButtonClass}>{t('common.save')}</button>
          </div>
        }
      >
        <textarea aria-label={t('readingLists.note')} className={modalTextareaClass} rows={4} autoFocus value={note} onChange={event => setNote(event.target.value)} />
      </ModalShell>

      <ConfirmDialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={deleteList}
        title={t('readingLists.deleteTitle')}
        description={t('readingLists.deleteDescription', { name: pendingDelete?.name || '' })}
        confirmLabel={t('common.delete')}
        tone="danger"
      />
    </div>
  );
}
