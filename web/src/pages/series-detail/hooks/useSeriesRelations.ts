import { useCallback, useEffect, useState } from 'react';
import { csrfHeaders, getApiErrorMessage, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import type { SeriesRelation, SeriesRelationCandidate } from '../types';

interface UseSeriesRelationsParams {
  seriesId: string | undefined;
  libraryId: number | undefined;
  relations: SeriesRelation[];
  setRelations: React.Dispatch<React.SetStateAction<SeriesRelation[]>>;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSeriesRelations({ seriesId, libraryId, relations, setRelations, showToast, t }: UseSeriesRelationsParams) {
  const [relationType, setRelationType] = useState('sequel');
  const [relationSearch, setRelationSearch] = useState('');
  const [relationCandidates, setRelationCandidates] = useState<SeriesRelationCandidate[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  useEffect(() => {
    if (!libraryId || !relationSearch.trim()) {
      setRelationCandidates([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setIsLoadingCandidates(true);
      const search = query({ libraryId, q: relationSearch.trim(), limit: 20, page: 1, sortBy: 'name_asc' });
      fetch(`/api/series/search${search}`, { headers: localeHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
        .then(async (res) => {
          await throwIfNotOk(res);
          return (await res.json()) as { items?: SeriesRelationCandidate[] | null };
        })
        .then((data) => {
          if (!active) return;
          const existingIds = new Set(relations.map((r) => r.target_series_id));
          const items = (data.items || [])
            .filter((item) => item.id !== Number(seriesId))
            .filter((item) => !existingIds.has(item.id))
            .slice(0, 12);
          setRelationCandidates(items);
        })
        .catch(() => {
          if (active) setRelationCandidates([]);
        })
        .finally(() => {
          if (active) setIsLoadingCandidates(false);
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [relationSearch, relations, seriesId, libraryId]);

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
      setRelationSearch(target?.title?.Valid ? target.title.String : target?.name || '');
    },
    [relationCandidates],
  );

  const addRelation = useCallback(async () => {
    if (!seriesId || !selectedTargetId) return;
    setIsAdding(true);
    try {
      const created = await fetch(`/api/series/${seriesId}/relations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify({ target_series_id: selectedTargetId, relation_type: relationType }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(created);
      const res = await fetch(`/api/series/${seriesId}/relations`, {
        headers: localeHeaders(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      const list: unknown = await res.json();
      setRelations(Array.isArray(list) ? (list as SeriesRelation[]) : []);
      setSelectedTargetId(null);
      setRelationSearch('');
      showToast(t('series.toast.relationAdded'), 'success');
    } catch (err) {
      showToast(getApiErrorMessage(err, t('series.toast.relationAddFailed')), 'error');
    } finally {
      setIsAdding(false);
    }
  }, [seriesId, selectedTargetId, relationType, setRelations, showToast, t]);

  const deleteRelation = useCallback(
    async (relation: SeriesRelation) => {
      try {
        const res = await fetch(`/api/relations/${relation.id}`, {
          method: 'DELETE',
          headers: { ...localeHeaders(), ...csrfHeaders() },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        setRelations((prev) => prev.filter((item) => item.id !== relation.id));
        showToast(t('series.toast.relationDeleted'), 'success');
      } catch (err) {
        showToast(getApiErrorMessage(err, t('series.toast.relationDeleteFailed')), 'error');
      }
    },
    [setRelations, showToast, t],
  );

  const updateRelation = useCallback(
    async (relation: SeriesRelation, newType: string) => {
      try {
        const res = await fetch(`/api/relations/${relation.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify({ relation_type: newType }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        setRelations((prev) =>
          prev.map((item) => (item.id === relation.id ? { ...item, relation_type: newType } : item))
        );
        showToast(t('series.toast.relationUpdated'), 'success');
      } catch (err) {
        showToast(getApiErrorMessage(err, t('series.toast.relationUpdateFailed')), 'error');
      }
    },
    [setRelations, showToast, t],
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
