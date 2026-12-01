import { useCallback, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { csrfHeaders, getApiErrorMessage, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import type { SeriesIdentification } from '../../../api/generated';
import { identifyAsOwner, loadIdentification, ownerPickMessage } from '../../../features/identification/ownerPick';
import { isIdentificationSource } from '../../../features/identification/sources';
import type { SearchResult, Series } from '../types';

// ScrapeSearchResponse 是 scrape-search 的应答；来源没有匹配时 results 是 null。
interface ScrapeSearchResponse {
  results: SearchResult[] | null;
  total: number;
}

// ScrapeOutcomeResponse 是 scrape 与 scrape-apply 共用的应答：outcome 是稳定的结果码，message 是老后端的兜底文案。
interface ScrapeOutcomeResponse {
  success?: boolean;
  scraped?: boolean;
  queued?: boolean;
  outcome?: string;
  field_count?: number;
  message?: string;
}

interface UseSeriesScrapeParams {
  seriesId: string | undefined;
  series: Series | null;
  reload: () => Promise<void>;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSeriesScrape({ seriesId, series, reload, showToast, t }: UseSeriesScrapeParams) {
  const invalidateLibrary = useLibraryInvalidation();
  const [scrapeMenuOpen, setScrapeMenuOpen] = useState(false);
  const [isScraping, setIsScraping] = useState(false);

  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchProvider, setSearchProvider] = useState('');
  const [modalSearchQuery, setModalSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [selectedSearchResult, setSelectedSearchResult] = useState<SearchResult | null>(null);
  const [currentOffset, setCurrentOffset] = useState(0);
  const [searchTotal, setSearchTotal] = useState(0);
  // 弹窗打开时系列的识别：弹窗据此提示撤换、标出排除候选。
  const [searchIdentification, setSearchIdentification] = useState<SeriesIdentification | null>(null);
  // 每记下一次人工识别就加一，识别区据此重读服务端的识别。
  const [identificationRevision, setIdentificationRevision] = useState(0);

  const closeSearchModal = useCallback(() => {
    setShowSearchModal(false);
    setSearchResults([]);
    setSelectedSearchResult(null);
    setSearchIdentification(null);
  }, []);

  const handleScrape = useCallback(
    async (providerKey: string) => {
      if (!seriesId) return;
      setScrapeMenuOpen(false);

      // 除 LLM 直接推理落库外，所有外部数据源（Bangumi/AniList/MangaDex/MyAnimeList/Comic Vine）
      // 都走“搜索候选 → 人工挑选”弹窗流程，后端 scrape-search/apply 与 provider 无关。
      if (providerKey !== 'llm') {
        setIsScraping(true);
        try {
          const [data, identification] = await Promise.all([
            searchScrapeCandidates(seriesId, { provider: providerKey }),
            isIdentificationSource(providerKey) ? loadIdentification(seriesId) : Promise.resolve(null),
          ]);
          setSearchIdentification(identification);
          setSearchProvider(providerKey);
          setModalSearchQuery(series?.title?.Valid && series.title.String ? series.title.String : series?.name || '');
          setShowSearchModal(true);

          if (data.results && data.results.length > 0) {
            setSearchResults(data.results);
            setSelectedSearchResult(data.results[0]);
          } else {
            setSearchResults([]);
            setSelectedSearchResult(null);
            showToast(t('series.toast.autoMatchNotFound'), 'error');
          }
        } catch (err) {
          showToast(`${t('series.toast.searchFailed')}: ${getApiErrorMessage(err, t('series.toast.searchFailed'))}`, 'error');
        } finally {
          setIsScraping(false);
        }
        return;
      }

      setIsScraping(true);
      try {
        const res = await fetch(`/api/series/${seriesId}/scrape`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify({ provider: providerKey }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        const data = (await res.json()) as ScrapeOutcomeResponse;
        // 依据后端稳定的 outcome 结果码决定提示级别并本地化文案，不解析 message 里的文本内容。
        const outcome = data.outcome;
        if (data.scraped || outcome === 'queued') {
          invalidateLibrary({ areas: ['reviews'] });
          showToast(t('series.toast.metadataReviewQueued', { count: data.field_count ?? 0 }), 'success');
          await reload();
        } else if (outcome === 'no_changes') {
          showToast(t('series.toast.noMetadataReviewChanges'), 'success');
        } else if (outcome === 'duplicate_ignored') {
          showToast(t('series.toast.scrapeDuplicate'), 'success');
        } else if (outcome === 'rejected_before') {
          // 与「队列里已有相同记录」区分开：这条是用户自己拒过的，
          // 文案要说明可以强制重新加入，否则误拒之后就是死胡同。
          showToast(t('series.toast.scrapeRejectedBefore'), 'success');
        } else if (outcome === 'all_locked') {
          showToast(t('series.toast.scrapeAllLocked'), 'success');
        } else {
          // outcome === 'not_found'，或老后端未返回 outcome 时兜底显示后端 message。
          showToast(data.message || t('series.toast.metadataNotFound'), 'error');
        }
      } catch (err) {
        showToast(`${t('series.toast.scrapeFailed')}: ${getApiErrorMessage(err, t('series.toast.scrapeFailed'))}`, 'error');
      } finally {
        setIsScraping(false);
      }
    },
    [seriesId, series, reload, showToast, t, invalidateLibrary],
  );

  const handleApplyMetadata = useCallback(
    async (metadata: SearchResult) => {
      if (!seriesId) return;
      // 目录来源的条目挑中即记为人工确认的识别，按识别策略补充；记不下来时弹窗留着，让人重试或改挑。
      if (isIdentificationSource(searchProvider)) {
        setIsScraping(true);
        try {
          const out = await identifyAsOwner(seriesId, searchProvider, metadata);
          const message = ownerPickMessage(out);
          closeSearchModal();
          invalidateLibrary({ areas: ['reviews'] });
          setIdentificationRevision((n) => n + 1);
          showToast(t(message.key, message.params), 'success');
          await reload();
        } catch (err) {
          showToast(getApiErrorMessage(err, t('identification.pick.failed')), 'error');
        } finally {
          setIsScraping(false);
        }
        return;
      }
      setShowSearchModal(false);
      setIsScraping(true);
      try {
        const res = await fetch(`/api/series/${seriesId}/scrape-apply${query({ provider: searchProvider })}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify(metadata),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        const data = (await res.json()) as ScrapeOutcomeResponse;
        if (data.success) {
          if (data.queued || data.outcome === 'queued') invalidateLibrary({ areas: ['reviews'] });
          const outcome = data.outcome;
          let msg: string;
          if (data.queued || outcome === 'queued') {
            msg = t('series.toast.metadataReviewQueued', { count: data.field_count || 0 });
          } else if (outcome === 'duplicate_ignored') {
            msg = t('series.toast.scrapeDuplicate');
          } else if (outcome === 'no_changes') {
            msg = t('series.toast.noMetadataReviewChanges');
          } else if (outcome === 'rejected_before') {
            msg = t('series.toast.scrapeRejectedBefore');
          } else if (outcome === 'all_locked') {
            msg = t('series.toast.scrapeAllLocked');
          } else {
            msg = data.message || t('series.toast.noMetadataReviewChanges');
          }
          showToast(msg, 'success');
          await reload();
        }
      } catch (err) {
        showToast(`${t('series.toast.applyMetadataFailed')}: ${getApiErrorMessage(err, t('series.toast.applyMetadataFailed'))}`, 'error');
      } finally {
        setIsScraping(false);
        setSearchResults([]);
        setSelectedSearchResult(null);
      }
    },
    [seriesId, searchProvider, reload, showToast, t, invalidateLibrary, closeSearchModal],
  );

  const handleModalReSearch = useCallback(
    async (offset = 0) => {
      if (!seriesId || !modalSearchQuery.trim()) return;
      setIsScraping(true);
      setCurrentOffset(offset);
      try {
        const data = await searchScrapeCandidates(seriesId, { provider: searchProvider, q: modalSearchQuery, offset });
        if (data.results && data.results.length > 0) {
          setSearchResults(data.results);
          setSelectedSearchResult(data.results[0]);
          setSearchTotal(data.total || 0);
          showToast(t('series.toast.searchFound', { count: data.results.length }), 'success');
        } else {
          setSearchResults([]);
          setSelectedSearchResult(null);
          setSearchTotal(0);
          showToast(t('series.toast.searchNoResult'), 'error');
        }
      } catch (err) {
        showToast(`${t('series.toast.searchFailed')}: ${getApiErrorMessage(err, t('series.toast.searchFailed'))}`, 'error');
      } finally {
        setIsScraping(false);
      }
    },
    [seriesId, searchProvider, modalSearchQuery, showToast, t],
  );

  return {
    scrapeMenuOpen,
    setScrapeMenuOpen,
    isScraping,
    showSearchModal,
    closeSearchModal,
    searchProvider,
    modalSearchQuery,
    setModalSearchQuery,
    searchResults,
    selectedSearchResult,
    setSelectedSearchResult,
    currentOffset,
    searchTotal,
    searchIdentification,
    identificationRevision,
    handleScrape,
    handleApplyMetadata,
    handleModalReSearch,
  };
}

/**
 * searchScrapeCandidates 向来源搜系列的候选，详情页与资料库网格的手动搜索弹窗共用。
 * 不给 q 时后端按系列标题搜，不给 offset 时从第一条起。经取数原语调用时传入它给的 signal，否则按 REQUEST_TIMEOUT_MS 超时。
 */
export async function searchScrapeCandidates(
  seriesId: number | string,
  params: { provider: string; q?: string; offset?: number },
  signal: AbortSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS),
): Promise<ScrapeSearchResponse> {
  const res = await fetch(`/api/series/${seriesId}/scrape-search${query(params)}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as ScrapeSearchResponse;
}
