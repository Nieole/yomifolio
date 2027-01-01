import { COLLECTIONS_CHANGED } from '../../../session/refreshHits';
import { useCallback, useState } from 'react';
import type { SmartFilter } from '../../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { DEFAULT_PAGE_SIZE, type SavedSmartFilter } from '../types';
import { EMPTY_ADVANCED_FILTERS, type AdvancedFilters } from './libraryQuery';
import { normalizeRemoteSmartFilter, smartFilterRequestBody } from './smartFilterNormalize';

interface UseSmartFiltersParams {
  libId: string | undefined;
  /** onError 提示一次失败：拿到的是文案键，或服务端已按界面语言给出的原因。 */
  onError: (msg: string) => void;
  onSaved: () => void;
  onApplied: (filter: SavedSmartFilter) => void;
}

// 保存视图时要收下的当前筛选状态。advanced 与 active* 同等重要——它同样决定视图的成员，
// 漏收就会存出一个条件比用户所见更宽的视图。
interface CurrentFilterState {
  activeTag: string | null;
  activeAuthor: string | null;
  activeStatus: string | null;
  activeLetter: string | null;
  advanced: AdvancedFilters;
  sortByField: string;
  sortDir: string;
  pageSize: number;
}

interface UseSmartFiltersResult {
  listError: string;
  listState: 'loading' | 'ready' | 'error';
  legacy: SavedSmartFilter[];
  savedSmartFilters: SavedSmartFilter[];
  saveSmartFilter: (rawName: string, current: CurrentFilterState) => Promise<void>;
  deleteSmartFilter: (id: string) => Promise<void>;
  applySmartFilter: (filter: SavedSmartFilter) => void;
  resetSmartFilters: () => void;
  ensureLoaded: () => void;
}

function smartFilterStorageKey(libraryId: string) {
  return `lib_smart_filters_${libraryId}`;
}

function smartFilterMigrationKey(libraryId: string) {
  return `lib_smart_filters_migrated_${libraryId}`;
}

function readSavedSmartFilters(libraryId: string): SavedSmartFilter[] {
  try {
    if (localStorage.getItem(smartFilterMigrationKey(libraryId)) === 'true') return [];
    const saved = localStorage.getItem(smartFilterStorageKey(libraryId));
    if (!saved) return [];
    const parsed = JSON.parse(saved) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedSmartFilter =>
      Boolean(
        item &&
          typeof item === 'object' &&
          'id' in item &&
          'name' in item &&
          typeof (item as SavedSmartFilter).id === 'string' &&
          typeof (item as SavedSmartFilter).name === 'string',
      ),
    );
  } catch {
    return [];
  }
}

// createSmartFilter 按名字新建或覆盖一个视图，返回服务端存下的那一份。没给 signal 时按默认超时。
function createSmartFilter(libraryId: string, filter: SavedSmartFilter, signal?: AbortSignal): Promise<SmartFilter> {
  return sendJSON<SmartFilter>('POST', `/api/libraries/${libraryId}/smart-filters/`, { body: smartFilterRequestBody(filter), signal });
}

export function useSmartFilters({
  libId,
  onError,
  onSaved,
  onApplied,
}: UseSmartFiltersParams): UseSmartFiltersResult {
  const [listError, setListError] = useState('');
  const [listState, setListState] = useState<UseSmartFiltersResult['listState']>('loading');
  const [legacy] = useState(() => libId ? readSavedSmartFilters(libId) : []);
  const [savedSmartFilters, setSavedSmartFilters] = useState<SavedSmartFilter[]>([]);
  const listRequest = useLatestRequest({
    refresh: { area: 'collections' },
    onRefresh: () => ensureLoaded(),
  });

  const ensureLoaded = useCallback(() => {
    if (!libId) return;
    void listRequest.run(
      (signal) => sendJSON<SmartFilter[]>('GET', `/api/libraries/${libId}/smart-filters/`, { signal }),
      {
        onSuccess: items => {
          setSavedSmartFilters(items.map(normalizeRemoteSmartFilter));
          setListState('ready');
        },
        onError: err => {
          setListError(getApiErrorMessage(err, ''));
          setSavedSmartFilters([]);
          setListState('error');
        },
      },
    );
  }, [libId, listRequest]);

  const saveSmartFilter = useCallback(
    async (rawName: string, current: CurrentFilterState) => {
      if (!libId) return;
      const name = rawName.trim() || `Filter ${savedSmartFilters.length + 1}`;
      const previous = savedSmartFilters;
      const filter: SavedSmartFilter = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        activeTag: current.activeTag,
        activeAuthor: current.activeAuthor,
        activeStatus: current.activeStatus,
        activeLetter: current.activeLetter,
        ...current.advanced,
        sortByField: current.sortByField,
        sortDir: current.sortDir,
        pageSize: current.pageSize,
        createdAt: new Date().toISOString(),
      };
      setSavedSmartFilters((prev) =>
        [filter, ...prev.filter((item) => item.name !== name)],
      );
      await listRequest.write((signal) => createSmartFilter(libId, filter, signal), {
        invalidates: COLLECTIONS_CHANGED,
        onSuccess: (stored) => {
          const saved = normalizeRemoteSmartFilter(stored);
          setSavedSmartFilters(current => [saved, ...current.filter(item => item.name !== saved.name)]);
          onSaved();
        },
        onError: (err) => {
          console.error('Failed to save smart filter', err);
          // 与 deleteSmartFilter 一样要回滚乐观插入：留下的条目带的是客户端 id，后端并不认识它，
          // 用户去删只会拿到 404，再被删除那侧的回滚原样放回来，只能刷新页面才消得掉。
          setSavedSmartFilters(previous);
          onError(getApiErrorMessage(err, 'home.smartFilters.saveFailed'));
        },
      });
    },
    [libId, savedSmartFilters, listRequest, onSaved, onError],
  );

  const deleteSmartFilter = useCallback(
    async (id: string) => {
      if (!libId) return;
      const previous = savedSmartFilters;
      setSavedSmartFilters(prev => prev.filter(item => item.id !== id));
      await listRequest.write((signal) => sendJSON('DELETE', `/api/smart-filters/${id}`, { signal }), {
        invalidates: COLLECTIONS_CHANGED,
        onError: (err) => {
          console.error('Failed to delete smart filter', err);
          setSavedSmartFilters(previous);
          onError(getApiErrorMessage(err, 'home.smartFilters.deleteFailed'));
        },
      });
    },
    [libId, savedSmartFilters, listRequest, onError],
  );

  const applySmartFilter = useCallback(
    (filter: SavedSmartFilter) => {
      onApplied(filter);
    },
    [onApplied],
  );

  const resetSmartFilters = useCallback(() => {
    onApplied({
      id: 'reset',
      name: '',
      activeTag: null,
      activeAuthor: null,
      activeStatus: null,
      activeLetter: null,
      ...EMPTY_ADVANCED_FILTERS,
      sortByField: 'name',
      sortDir: 'asc',
      pageSize: DEFAULT_PAGE_SIZE,
      createdAt: new Date().toISOString(),
    });
  }, [onApplied]);

  return { listError, listState, legacy, savedSmartFilters, saveSmartFilter, deleteSmartFilter, applySmartFilter, resetSmartFilters, ensureLoaded };
}
