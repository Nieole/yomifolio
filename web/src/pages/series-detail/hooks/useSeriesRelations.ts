import { useCallback, useEffect, useState } from 'react';
import { getApiErrorMessage, localeHeaders, query, sendJSON, throwIfNotOk } from '../../../api/http';
import type { CreateRelationRequest, SeriesListItem, SeriesPage, SeriesRelation, SeriesRelationCreation, SeriesRelationRef, UpdateRelationRequest } from '../../../api/generated';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';
import { useCommandNotice } from './commandNotice';

/**
 * useSeriesRelations 是侧栏「系列关系」：在本资料库里找候选，关系的增、改、删都是工作区上的命令，写完以重读的
 * 上下文为准，不在本地修补关系列表。关系一变后端会重建作品群并推送全量刷新，它与命令的重读合并成一次。
 */
export function useSeriesRelations({ seriesId, series, relations, command }: Pick<SeriesWorkspace, 'seriesId' | 'series' | 'relations' | 'command'>) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const notice = useCommandNotice();
  const libraryId = series?.library_id;
  const [relationType, setRelationType] = useState('sequel');
  const [relationSearch, setRelationSearch] = useState('');
  const [relationCandidates, setRelationCandidates] = useState<SeriesListItem[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  // 改了关键词就作废在飞的那次搜索，不等去抖结束：旧关键词的候选不能在去抖窗口里落地。
  const candidateSearch = useLatestRequest();
  useEffect(() => {
    candidateSearch.invalidate();
    if (!libraryId || !relationSearch.trim()) {
      setRelationCandidates([]);
      setIsLoadingCandidates(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsLoadingCandidates(true);
      const search = query({ libraryId, q: relationSearch.trim(), limit: 20, page: 1, sortBy: 'name_asc' });
      void candidateSearch.run(async (signal) => {
        const res = await fetch(`/api/series/search${search}`, { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return (await res.json()) as SeriesPage;
      }, {
        onSuccess: (data) => {
          const existingIds = new Set(relations.map((r) => r.target_series_id));
          const items = data.items
            .filter((item) => item.id !== Number(seriesId))
            .filter((item) => !existingIds.has(item.id))
            .slice(0, 12);
          setRelationCandidates(items);
        },
        onError: () => setRelationCandidates([]),
        onSettled: () => setIsLoadingCandidates(false),
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [candidateSearch, relationSearch, relations, seriesId, libraryId]);

  const onSearchChange = useCallback((value: string) => {
    setRelationSearch(value);
    setSelectedTargetId(null);
  }, []);

  const onSelectTarget = useCallback(
    (id: number) => {
      if (id === 0) {
        setSelectedTargetId(null);
        setRelationSearch('');
        return;
      }
      const target = relationCandidates.find((item) => item.id === id);
      setSelectedTargetId(id);
      setRelationSearch(target ? target.title ?? target.name : '');
    },
    [relationCandidates],
  );

  const addRelation = useCallback(async () => {
    if (!seriesId || !selectedTargetId) return;
    setIsAdding(true);
    const body: CreateRelationRequest = { target_series_id: selectedTargetId, relation_type: relationType };
    const added = await command((signal) => sendJSON<SeriesRelationCreation>('POST', `/api/series/${seriesId}/relations`, { body, signal }), {
      invalidates: { seriesId },
      onSuccess: () => {
        setSelectedTargetId(null);
        setRelationSearch('');
      },
      onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.relationAddFailed')), 'error'),
    });
    if (added.status === 'void') return;
    setIsAdding(false);
    if (added.status === 'done') notice('series.toast.relationAdded', added.refresh);
  }, [seriesId, selectedTargetId, relationType, command, notice, showToast, t]);

  const deleteRelation = useCallback(
    async (relation: SeriesRelation) => {
      if (!seriesId) return;
      const deleted = await command((signal) => sendJSON<SeriesRelationRef>('DELETE', `/api/relations/${relation.id}`, { signal }), {
        invalidates: { seriesId },
        onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.relationDeleteFailed')), 'error'),
      });
      if (deleted.status === 'done') notice('series.toast.relationDeleted', deleted.refresh);
    },
    [seriesId, command, notice, showToast, t],
  );

  const updateRelation = useCallback(
    async (relation: SeriesRelation, newType: string) => {
      if (!seriesId) return;
      const body: UpdateRelationRequest = { relation_type: newType };
      const updated = await command((signal) => sendJSON<SeriesRelationRef>('PUT', `/api/relations/${relation.id}`, { body, signal }), {
        invalidates: { seriesId },
        onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.relationUpdateFailed')), 'error'),
      });
      if (updated.status === 'done') notice('series.toast.relationUpdated', updated.refresh);
    },
    [seriesId, command, notice, showToast, t],
  );

  return {
    relationType,
    setRelationType,
    relationSearch,
    relationCandidates,
    selectedTargetId,
    isLoadingCandidates,
    isAdding,
    onSearchChange,
    onSelectTarget,
    addRelation,
    updateRelation,
    deleteRelation,
  };
}
