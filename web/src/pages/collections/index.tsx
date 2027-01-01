/**
 * 本文件是前端合集页面的编排入口，负责手工合集与智能书架的加载、选中、增删改、
 * 智能书架编辑与快照固化等交互状态与数据流；具体展示拆分到同目录的列表/详情/弹窗子组件。
 * 维护时应关注状态与各子组件的受控同步、操作后刷新，以及手工/智能书架的行为差异。
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useBrowseEntry } from '../../session/BrowseHistoryProvider';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { CollectionView, SmartCollectionSnapshotPreview, SmartFilter } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useLatestRequest, type Load } from '../../hooks/useLatestRequest';
import { COLLECTIONS_CHANGED } from '../../session/refreshHits';
import { FolderHeart, Plus } from 'lucide-react';
import { useAuth } from '../../auth/AuthProvider';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { useCollectionSeries } from './useCollectionSeries';
import { FavoriteShelf } from './FavoriteShelf';
import { isReadOnlyCollection } from './types';
import { CollectionListPanel, type CollectionTab } from './CollectionListPanel';
import { CollectionDetailPanel } from './CollectionDetailPanel';
import { CreateCollectionModal, EditCollectionModal } from './CollectionFormModals';
import { SmartEditModal, type SmartShelfDraft } from './SmartEditModal';
import { DEFAULT_VIEW } from '../library/hooks/libraryQuery';
import { smartFilterConditions, smartFilterView } from '../library/hooks/smartFilterNormalize';
import { SnapshotModal } from './SnapshotModal';
import { FranchiseRepairStatus } from '../../features/organize/FranchiseRepairStatus';


export default function Collections() {
  const { t } = useI18n();
  const { showToast } = useToast();
  // 合集与智能书架是站点级数据（表里没有 user_id），新建、改名、删除、快照与成员增删在后端
  // 一律要管理员；浏览是读操作，普通用户照旧。
  const { isAdmin } = useAuth();
  const [collections, setCollections] = useState<CollectionView[]>([]);
  const [selected, setSelected] = useState<CollectionView | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [showEdit, setShowEdit] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [smartDraft, setSmartDraft] = useState<SmartShelfDraft>({ name: '', view: DEFAULT_VIEW });
  const [showSmartEdit, setShowSmartEdit] = useState(false);
  const [showSnapshot, setShowSnapshot] = useState(false);
  const [snapshotName, setSnapshotName] = useState('');
  const [snapshotDesc, setSnapshotDesc] = useState('');
  const [snapshotPreview, setSnapshotPreview] = useState<SmartCollectionSnapshotPreview | null>(null);
  const [snapshotPreviewLoading, setSnapshotPreviewLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingDeleteCollection, setPendingDeleteCollection] = useState<CollectionView | null>(null);
  const [pendingDeleteSmart, setPendingDeleteSmart] = useState<CollectionView | null>(null);
  const entry = useBrowseEntry();
  const restore = useRef(entry?.collection);
  const [search] = useSearchParams();
  const [kindTab, setKindTab] = useState<CollectionTab>(entry?.staffPicksPage ? 'picks' : restore.current?.tab ?? (search.get('tab') === 'smart' ? 'smart' : 'all'));
  const navigate = useNavigate();
  const snapshotPreviewRequest = useLatestRequest();
  // 页面上的写都挂在选中合集的作用域上：切换选中项之后，迟到的答复不再改界面、不再提示，声明的失效照发。
  const selectionRequest = useLatestRequest({ scope: selected?.view_id });
  // 合集区域刷新时重取左栏，并静默重取选中合集的成员。
  const collectionsRequest = useLatestRequest({
    refresh: { area: 'collections' },
    onRefresh: () => {
      fetchCollections();
    },
  });

  // 成员响应里回显的筛选定义比左栏列表新（用户可能刚在别处改过），认准是当前选中的那一个才回灌。
  const applySmartFilter = useCallback((viewID: string, filter: SmartFilter) => {
    setSelected((current) => current?.view_id === viewID ? { ...current, smart_filter: filter } : current);
  }, []);

  const series = useCollectionSeries(applySmartFilter);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const refreshMembers = series.refresh;
  const clearMembers = series.clear;

  const fetchCollections = useCallback(() => {
    void collectionsRequest.run((signal) => sendJSON<CollectionView[]>('GET', '/api/collection-views', { signal }), {
      onSuccess: next => {
        setListError(null);
        setCollections(next);
        const current = selectedRef.current;
        if (!current) return;
        const updated = next.find(item => item.view_id === current.view_id);
        if (updated) {
          setSelected(updated);
          refreshMembers(updated);
        } else {
          setSelected(null);
          clearMembers();
          setShowSmartEdit(false);
          setShowSnapshot(false);
        }
      },
      onError: err => setListError(getApiErrorMessage(err, '')),
      onSettled: () => setLoading(false),
    });
  }, [collectionsRequest, refreshMembers, clearMembers]);


  useEffect(() => {
    fetchCollections();
  }, [fetchCollections]);

  const loaded = useRef(0);
  useEffect(() => {
    if (loading || !restore.current) return;
    const saved = restore.current;
    const match = collections.find(item => item.view_id === saved.id);
    if (!match) return;
    if (!selected) {
      setSelected(match);
      series.open(match);
    } else if (selected.view_id !== saved.id || series.items.length >= saved.count) {
      restore.current = undefined;
    } else if (series.hasMore && series.items.length > loaded.current) {
      loaded.current = series.items.length;
      series.loadMore();
    }
  }, [collections, loading, selected, series]);

  useEffect(() => {
    if (entry && selected && kindTab !== 'picks') entry.collection = { id: selected.view_id, tab: kindTab, count: series.items.length };
  }, [entry, selected, kindTab, series.items.length]);

  const selectCollection = (c: CollectionView) => {
    restore.current = undefined;
    setSelected(c);
    series.open(c);
  };

  const openSmartEdit = () => {
    if (!selected || selected.kind !== 'smart') return;
    const filter = selected.smart_filter;
    setSmartDraft({ name: selected.name, view: filter ? smartFilterView(filter) : DEFAULT_VIEW });
    setShowSmartEdit(true);
  };

  // 写操作失败时显示后端按界面语言给的说明；意外错误没有说明，就说是哪项操作失败。
  const reportFailure = (fallbackKey: string) => (err: unknown) => {
    showToast(getApiErrorMessage(err, t(fallbackKey)), 'error');
  };

  // write 发一次合集页的写：onSuccess 是界面收尾，失败按 fallbackKey 提示。合集页的写都改动合集区域：左栏、选中合集
  // 的成员与作品群状态都订阅它，写提交之后由它们各自重取。
  const write = <T,>(load: Load<T>, onSuccess: (value: T) => void, fallbackKey: string) => {
    void selectionRequest.write(load, { invalidates: COLLECTIONS_CHANGED, onSuccess, onError: reportFailure(fallbackKey) });
  };

  const submitSmartEdit = () => {
    if (!selected || selected.kind !== 'smart' || !smartDraft.name.trim()) return;
    write((signal) => sendJSON<SmartFilter>('PUT', `/api/smart-filters/${selected.numeric_id}`, {
      body: { name: smartDraft.name, ...smartFilterConditions(smartDraft.view) },
      signal,
    }), (filter) => {
      setShowSmartEdit(false);
      // 筛选条件可能连每页条数一起变了：按新定义从第一页重开右栏。
      selectCollection({ ...selected, name: filter.name, numeric_id: filter.id, smart_filter: filter });
    }, 'collections.smartSaveFailed');
  };

  const deleteSmart = (item: CollectionView) => {
    write((signal) => sendJSON('DELETE', `/api/smart-filters/${item.numeric_id}`, { signal }), () => {
      if (selected?.view_id === item.view_id) {
        setSelected(null);
        series.clear();
      }
    }, 'collections.smartDeleteFailed');
  };

  const openSnapshot = () => {
    if (!selected || selected.kind !== 'smart') return;
    setSnapshotName(selected.name);
    setSnapshotDesc('');
    setSnapshotPreview(null);
    setShowSnapshot(true);
  };

  // 防抖只清得掉还没发出的定时器，清不掉已经发出的那一份：接着改名字，先发的预览后到就盖掉新的，
  // 转圈也被它提前关掉。发出去的这份因此也只认最新一次。
  useEffect(() => {
    if (!showSnapshot || !selected || selected.kind !== 'smart') return;
    const timer = window.setTimeout(() => {
      setSnapshotPreviewLoading(true);
      void snapshotPreviewRequest.run(
        (signal) => sendJSON<SmartCollectionSnapshotPreview>('GET', `/api/collection-views/smart/${selected.numeric_id}/snapshot-preview`, {
          query: { name: snapshotName, description: snapshotDesc, preview_limit: 8 },
          signal,
        }),
        {
          onSuccess: (preview) => setSnapshotPreview(preview),
          onSettled: () => setSnapshotPreviewLoading(false),
        },
      );
    }, 220);
    return () => window.clearTimeout(timer);
  }, [selected, showSnapshot, snapshotName, snapshotDesc, snapshotPreviewRequest]);

  // 重名等拒绝由后端说明（重名不区分大小写、已裁掉首尾空白）。弹窗保持打开，用户改个名字就能重试。
  const submitSnapshot = () => {
    if (!selected || selected.kind !== 'smart' || !snapshotName.trim()) return;
    if (snapshotPreview && snapshotPreview.snapshot_count <= 0) return;
    write((signal) => sendJSON('POST', `/api/collection-views/smart/${selected.numeric_id}/snapshot`, {
      body: { name: snapshotName, description: snapshotDesc },
      signal,
    }), () => setShowSnapshot(false), 'collections.saveFailed');
  };

  const handleCreate = () => {
    if (!newName.trim()) return;
    write((signal) => sendJSON('POST', '/api/collections/', { body: { name: newName, description: newDesc }, signal }), () => {
      setNewName('');
      setNewDesc('');
      setShowCreate(false);
    }, 'collections.saveFailed');
  };

  const handleEditSubmit = () => {
    if (!selected || !editName.trim()) return;
    if (selected.kind !== 'collection') return;
    write((signal) => sendJSON('PUT', `/api/collections/${selected.numeric_id}`, { body: { name: editName, description: editDesc }, signal }), () => {
      setShowEdit(false);
      setSelected({ ...selected, name: editName.trim(), description: editDesc.trim() });
    }, 'collections.saveFailed');
  };

  const handleDelete = (item: CollectionView) => {
    write((signal) => sendJSON('DELETE', `/api/collections/${item.numeric_id}`, { signal }), () => {
      if (selected?.view_id === item.view_id) {
        setSelected(null);
        series.clear();
      }
    }, 'collections.deleteFailed');
  };

  const handleRemoveSeries = (seriesId: number) => {
    if (!selected || selected.kind !== 'collection') return;
    write(
      (signal) => sendJSON('DELETE', `/api/collections/${selected.numeric_id}/series/${seriesId}`, { signal }),
      () => series.removeSeries(seriesId),
      'collections.removeSeriesFailed',
    );
  };

  function failure(message: string, retry: () => void) {
    return <div role="alert" className="p-6 text-gray-200 lg:col-span-2">
      <span>{message || t('collections.loadFailed')}</span>
      <button className="p-3 text-komgaPrimary" onClick={retry}>{t('common.retry')}</button>
    </div>;
  }
  const groups = {
    all: collections,
    manual: collections.filter(c => c.kind === 'collection' && !isReadOnlyCollection(c)),
    smart: collections.filter(c => c.kind === 'smart'),
  };

  if (listError !== null) return failure(listError, fetchCollections);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-komgaPrimary"></div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto">
      {/* 标题 + 新建按钮 */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <FolderHeart className="w-7 h-7 text-komgaPrimary" />
          <h1 className="text-2xl font-bold text-white tracking-tight">{t('collections.title')}</h1>
        </div>
        {isAdmin && (
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-2 px-4 py-2 bg-komgaPrimary hover:bg-komgaPrimaryHover text-white rounded-lg transition-colors text-sm font-medium"
          >
            <Plus className="w-4 h-4" />
            {t('collections.create')}
          </button>
        )}
      </div>

      <FranchiseRepairStatus isAdmin={isAdmin} />

      <CreateCollectionModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        name={newName}
        onNameChange={setNewName}
        desc={newDesc}
        onDescChange={setNewDesc}
        onSubmit={handleCreate}
        t={t}
      />

      <EditCollectionModal
        open={showEdit}
        onClose={() => setShowEdit(false)}
        name={editName}
        onNameChange={setEditName}
        desc={editDesc}
        onDescChange={setEditDesc}
        onSubmit={handleEditSubmit}
        t={t}
      />

      <ConfirmDialog
        open={pendingDeleteCollection !== null}
        onClose={() => setPendingDeleteCollection(null)}
        onConfirm={() => {
          if (!pendingDeleteCollection) return;
          handleDelete(pendingDeleteCollection);
          setPendingDeleteCollection(null);
        }}
        title={t('collections.deleteTitle')}
        description={t('collections.deleteDescription', { name: pendingDeleteCollection?.name || '' })}
        confirmLabel={t('collections.confirmDelete')}
        tone="danger"
      />

      <ConfirmDialog
        open={pendingDeleteSmart !== null}
        onClose={() => setPendingDeleteSmart(null)}
        onConfirm={() => {
          if (!pendingDeleteSmart) return;
          deleteSmart(pendingDeleteSmart);
          setPendingDeleteSmart(null);
        }}
        title={t('collections.deleteSmartTitle')}
        description={t('collections.deleteSmartDescription', { name: pendingDeleteSmart?.name || '' })}
        confirmLabel={t('collections.confirmDelete')}
        tone="danger"
      />

      <SmartEditModal
        open={showSmartEdit}
        onClose={() => setShowSmartEdit(false)}
        onSubmit={submitSmartEdit}
        draft={smartDraft}
        onChange={setSmartDraft}
        t={t}
      />

      <SnapshotModal
        open={showSnapshot}
        onClose={() => setShowSnapshot(false)}
        onSubmit={submitSnapshot}
        name={snapshotName}
        onNameChange={setSnapshotName}
        desc={snapshotDesc}
        onDescChange={setSnapshotDesc}
        preview={snapshotPreview}
        previewLoading={snapshotPreviewLoading}
        t={t}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <CollectionListPanel
          groups={groups}
          kindTab={kindTab}
          onKindTabChange={tab => {
            if (tab === kindTab) return;
            restore.current = undefined;
            if (entry) {
              entry.collection = undefined;
              entry.staffPicksPage = undefined;
            }
            setSelected(null);
            series.clear();
            setKindTab(tab);
          }}
          selected={selected}
          onSelect={selectCollection}
          onRequestDeleteCollection={setPendingDeleteCollection}
          onRequestDeleteSmart={setPendingDeleteSmart}
          canManage={isAdmin}
          t={t}
        />

        {kindTab === 'picks' ? <FavoriteShelf /> : groups[kindTab].length > 0 && (
          <div className="min-w-0 lg:col-span-2">
            {selected && series.error && !series.error.append && failure(series.error.message, () => series.refresh(selected))}
            {(!series.error || series.items.length > 0) && <CollectionDetailPanel
              selected={selected}
              seriesItems={series.items}
              seriesTotal={series.total}
              hasMore={series.hasMore}
              loading={series.loading}
              onLoadMore={series.loadMore}
              onEditCollection={() => {
                if (!selected) return;
                setEditName(selected.name);
                setEditDesc(selected.description);
                setShowEdit(true);
              }}
              onOpenSmartEdit={openSmartEdit}
              onOpenSnapshot={openSnapshot}
              onRemoveSeries={handleRemoveSeries}
              onOpenSeries={(seriesId) => navigate(`/series/${seriesId}`)}
              canManage={isAdmin}
              t={t}
            />}
            {series.error?.append && failure(series.error.message, series.loadMore)}
          </div>
        )}
      </div>
    </div>
  );
}
