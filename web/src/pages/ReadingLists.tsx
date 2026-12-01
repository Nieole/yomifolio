import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { csrfHeaders, getApiErrorMessage, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../api/http';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { ArrowDown, ArrowUp, BookOpen, ListOrdered, Pencil, Play, Plus, Search, Trash2, X } from 'lucide-react';
import { ModalShell } from '../components/ui/ModalShell';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { modalGhostButtonClass, modalInputClass, modalPrimaryButtonClass, modalTextareaClass } from '../components/ui/modalStyles';
import { useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n/LocaleProvider';
import { useToast } from '../components/ToastProvider';
import type { SearchHit } from '../components/layout/types';
import type { ReadingListItemView, ReadingListSummary, ReadingListView } from '../api/generated';

export default function ReadingLists() {
  const { t } = useI18n();
  const { showToast } = useToast();
  // 阅读清单是站点级数据（表里没有 user_id），增删改与排序在后端一律要管理员；浏览与「继续阅读」
  // 是读操作，普通用户照旧。
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [lists, setLists] = useState<ReadingListSummary[]>([]);
  const [selected, setSelected] = useState<ReadingListView | null>(null);
  const [items, setItems] = useState<ReadingListItemView[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ReadingListView | null>(null);
  const [seriesQuery, setSeriesQuery] = useState('');
  const [seriesResults, setSeriesResults] = useState<SearchHit[]>([]);
  const [listProgress, setListProgress] = useState<Record<number, { read: number; total: number }>>({});
  // 阅读清单区域刷新时重取左栏；重取换掉了选中项对象，右栏随之重取。
  const listsRequest = useLatestRequest({ refresh: { area: 'reading-lists' }, onRefresh: () => { void loadLists(); } });
  // 右栏只认最新一次取数：切清单时上一个清单迟到的成员不能落到界面上。
  const itemsRequest = useLatestRequest();
  // 系列搜索被新输入打断的静默放弃，超时与其他失败按失败提示。
  const searchRequest = useLatestRequest();
  // 清单的增删改各自落地，只用 follow：互不取代，离开页面或换了会话之后迟到的结果不再提示。
  const writeRequest = useLatestRequest();

  const loadLists = useCallback(() => {
    setLoading(true);
    return listsRequest.run(
      async (signal) => {
        const res = await fetch('/api/reading-lists/', { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return (await res.json()) as ReadingListSummary[];
      },
      {
        onSuccess: (next) => {
          setLists(next);
          setSelected((current) => current ? next.find((item) => item.id === current.id) || next[0] || null : next[0] || null);
        },
        onError: (error) => showToast(getApiErrorMessage(error, t('readingLists.toast.listFailed')), 'error'),
        onSettled: () => setLoading(false),
      },
    );
  }, [listsRequest, showToast, t]);

  useEffect(() => {
    queueMicrotask(() => { void loadLists(); });
  }, [loadLists]);

  useEffect(() => {
    if (!selected) {
      itemsRequest.invalidate();
      queueMicrotask(() => setItems([]));
      return;
    }
    // 切清单先清空右栏，只收最新一次的响应：留着上一个清单的系列、标题却是新清单的，用户分辨不出来。
    // 失败同样只认最新一次——落到空列表加一条报错，而不是把旧成员冒充成新清单的成员。
    setItems([]);
    void itemsRequest.run(
      async (signal) => {
        const res = await fetch(`/api/reading-lists/${selected.id}/items`, { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return (await res.json()) as ReadingListItemView[];
      },
      {
        onSuccess: (next) => {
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
        onError: (error) => {
          setItems([]);
          showToast(getApiErrorMessage(error, t('readingLists.toast.loadFailed')), 'error');
        },
      },
    );
  }, [selected, itemsRequest, showToast, t]);

  useEffect(() => {
    const term = seriesQuery.trim();
    if (!term) {
      searchRequest.invalidate();
      queueMicrotask(() => setSeriesResults([]));
      return;
    }
    void searchRequest.run(
      async (signal) => {
        const res = await fetch(`/api/search${query({ q: term, target: 'series' })}`, { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return (await res.json()) as { hits?: SearchHit[] };
      },
      {
        onSuccess: (data) => setSeriesResults(data.hits || []),
        onError: () => {
          setSeriesResults([]);
          showToast(t('readingLists.toast.searchFailed'), 'error');
        },
      },
    );
  }, [seriesQuery, searchRequest, showToast, t]);

  const openCreate = () => {
    setName('');
    setDescription('');
    setShowCreate(true);
  };

  const openEdit = () => {
    if (!selected) return;
    setName(selected.name);
    setDescription(selected.description || '');
    setShowEdit(true);
  };

  // 写入不接原语的 signal，照旧自带超时：已经发出的写不该因为界面换了目标就半路断开。
  const write = <T,>(send: () => Promise<T>, onSuccess: (value: T) => void, fallbackKey: string) => {
    void writeRequest.follow(send, {
      onSuccess,
      onError: (error) => showToast(getApiErrorMessage(error, t(fallbackKey)), 'error'),
    });
  };

  const saveCreate = () => {
    if (!name.trim()) return;
    write(async () => {
      const res = await fetch('/api/reading-lists/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify({ name, description }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      return (await res.json()) as ReadingListView;
    }, (created) => {
      setShowCreate(false);
      setSelected(created);
      void loadLists();
    }, 'readingLists.toast.createFailed');
  };

  const saveEdit = () => {
    if (!selected || !name.trim()) return;
    const id = selected.id;
    write(async () => {
      const res = await fetch(`/api/reading-lists/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify({ name, description }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      return (await res.json()) as ReadingListView;
    }, (saved) => {
      setShowEdit(false);
      setSelected(saved);
      void loadLists();
    }, 'readingLists.toast.updateFailed');
  };

  const deleteList = () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    write(async () => {
      const res = await fetch(`/api/reading-lists/${target.id}`, {
        method: 'DELETE',
        headers: { ...localeHeaders(), ...csrfHeaders() },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
    }, () => {
      setSelected((current) => (current?.id === target.id ? null : current));
      setPendingDelete(null);
      void loadLists();
    }, 'readingLists.toast.deleteFailed');
  };

  const addSeries = (hit: SearchHit) => {
    if (!selected) return;
    const id = Number((hit.id || hit.fields?.id || '').replace('s_', ''));
    if (!id) return;
    // 这条重取也整份覆盖右栏，同样只认最新一次：加完这一步用户可能已经切走了。用 follow 而不是 run
    // ——它该被后发的切换作废，却不该反过来作废右栏正在取的那一份。
    // 写入不接原语的 signal：已经发出的添加不该因为用户切走就半路断开。
    void itemsRequest.follow(
      async (signal) => {
        const added = await fetch(`/api/reading-lists/${selected.id}/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify({ series_id: id }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(added);
        setSeriesQuery('');
        setSeriesResults([]);
        const res = await fetch(`/api/reading-lists/${selected.id}/items`, { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return (await res.json()) as ReadingListItemView[];
      },
      {
        onSuccess: (data) => {
          setItems(data);
          void loadLists();
        },
        onError: (error) => {
          showToast(getApiErrorMessage(error, t('readingLists.toast.addFailed')), 'error');
        },
      },
    );
  };

  // 后端对「条目不在这个清单里」返回 404，所以这里不能再无条件把它从列表里划掉：
  // 划掉再刷新它又回来，正是要修的那种「时灵时不灵」。失败时留在原位并报错。
  const removeItem = (item: ReadingListItemView) => {
    if (!selected) return;
    fetch(`/api/reading-lists/${selected.id}/items/${item.id}`, {
      method: 'DELETE',
      headers: { ...localeHeaders(), ...csrfHeaders() },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).then(throwIfNotOk).then(() => {
      setItems((prev) => prev.filter((entry) => entry.id !== item.id));
      void loadLists();
    }).catch((error) => {
      showToast(getApiErrorMessage(error, t('readingLists.toast.removeFailed')), 'error');
    });
  };

  // 乐观换位后若后端整批回滚（列表里混进了别的清单的条目），必须把顺序退回去，
  // 否则界面显示的是一个没存下来的排序。
  const reorder = (index: number, direction: -1 | 1) => {
    if (!selected) return;
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= items.length) return;
    const previous = items;
    const next = [...items];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    setItems(next);
    fetch(`/api/reading-lists/${selected.id}/items/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
      body: JSON.stringify({ item_ids: next.map((item) => item.id) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).then(throwIfNotOk)
      .catch((error) => {
        setItems(previous);
        showToast(getApiErrorMessage(error, t('readingLists.toast.reorderFailed')), 'error');
      });
  };

  if (loading) {
    return <div className="flex min-h-[60vh] items-center justify-center text-gray-500">{t('common.loading')}</div>;
  }

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-8">
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ListOrdered className="h-7 w-7 text-komgaPrimary" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">{t('readingLists.title')}</h1>
            <p className="text-sm text-gray-500">{t('readingLists.subtitle')}</p>
          </div>
        </div>
        {isAdmin && (
          <button onClick={openCreate} className="flex items-center gap-2 rounded-lg bg-komgaPrimary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-komgaPrimaryHover">
            <Plus className="h-4 w-4" />
            {t('readingLists.create')}
          </button>
        )}
      </div>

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
                <div className="font-medium text-white">{list.name}</div>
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
                    <h2 className="text-xl font-semibold text-white">{selected.name}</h2>
                    {selected.description && <p className="mt-1 text-sm text-gray-500">{selected.description}</p>}
                  </div>
                  {isAdmin && (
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

                {isAdmin && (
                <div className="relative mt-5">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-500" />
                  <input
                    value={seriesQuery}
                    onChange={(event) => setSeriesQuery(event.target.value)}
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

              {items.length === 0 ? (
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
                          <button onClick={() => navigate(`/series/${item.series_id}`)} className="truncate text-left font-medium text-white hover:text-komgaPrimary">{title}</button>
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
                          {item.note && <p className="mt-2 text-xs text-gray-400">{item.note}</p>}
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button disabled={!item.next_book_id} onClick={() => navigate(`/reader/${item.next_book_id}`)} className="inline-flex items-center gap-1 rounded-lg bg-komgaPrimary px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:bg-gray-800 disabled:text-gray-500">
                              <Play className="h-3 w-3" />
                              {t('readingLists.readNext')}
                            </button>
                            {isAdmin && (
                              <>
                                <button onClick={() => reorder(index, -1)} disabled={index === 0} className="rounded-lg border border-gray-800 p-1.5 text-gray-400 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                                <button onClick={() => reorder(index, 1)} disabled={index === items.length - 1} className="rounded-lg border border-gray-800 p-1.5 text-gray-400 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                                <button onClick={() => removeItem(item)} className="rounded-lg border border-red-900/50 p-1.5 text-red-300"><X className="h-3.5 w-3.5" /></button>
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
          ) : (
            <div className="flex min-h-[40vh] items-center justify-center rounded-2xl border border-gray-800 text-gray-500">{t('readingLists.pickLeft')}</div>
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
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('readingLists.namePlaceholder')} className={modalInputClass} autoFocus />
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t('readingLists.descriptionPlaceholder')} rows={4} className={modalTextareaClass} />
        </div>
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
