import { useCallback, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { csrfHeaders, getApiErrorMessage, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import type { ScrapeRequest, ScrapeResult, SeriesIdentification, SeriesMetadata, SeriesView } from '../../../api/generated';
import { identifyAsOwner, loadIdentification, ownerPickMessage } from '../../../features/identification/ownerPick';
import { isIdentificationSource } from '../../../features/identification/sources';
import { applyScrapedEntry, scrapeNotice, searchScrapeCandidates } from '../../../features/series-metadata/scrape';

interface UseSeriesScrapeParams {
  seriesId: string | undefined;
  series: SeriesView | null;
  reload: () => Promise<unknown>;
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
  const [searchResults, setSearchResults] = useState<SeriesMetadata[]>([]);
  const [selectedSearchResult, setSelectedSearchResult] = useState<SeriesMetadata | null>(null);
  const [currentOffset, setCurrentOffset] = useState(0);
  const [searchTotal, setSearchTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  // 弹窗打开时系列的识别：弹窗据此提示撤换、标出排除候选。
  const [searchIdentification, setSearchIdentification] = useState<SeriesIdentification | null>(null);
  // 每记下一次人工识别就加一，识别区据此重读服务端的识别。
  const [identificationRevision, setIdentificationRevision] = useState(0);
  // 弹窗里的重搜与翻页只采用最后一次：先发后到的候选不盖掉新结果，也不弹旧提示。
  const reSearchRequest = useLatestRequest();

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
          setModalSearchQuery(series?.title || series?.name || '');
          setShowSearchModal(true);

          setSearchResults(data.results);
          setSelectedSearchResult(data.results[0] ?? null);
          setCurrentOffset(data.offset);
          setSearchTotal(data.total);
          setNextOffset(data.next_offset);
          if (data.results.length === 0) showToast(t('series.toast.autoMatchNotFound'), 'error');
        } catch (err) {
          showToast(getApiErrorMessage(err, t('series.toast.searchFailed')), 'error');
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
          body: JSON.stringify({ provider: providerKey } satisfies ScrapeRequest),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        const scraped = (await res.json()) as ScrapeResult;
        const notice = scrapeNotice(scraped);
        showToast(t(notice.key, notice.params), notice.level);
        if (scraped.outcome === 'queued') {
          invalidateLibrary({ areas: ['reviews'] });
          await reload();
        }
      } catch (err) {
        showToast(getApiErrorMessage(err, t('series.toast.scrapeFailed')), 'error');
      } finally {
        setIsScraping(false);
      }
    },
    [seriesId, series, reload, showToast, t, invalidateLibrary],
  );

  const handleApplyMetadata = useCallback(
    async (metadata: SeriesMetadata) => {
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
        const applied = await applyScrapedEntry(seriesId, searchProvider, metadata);
        if (applied.outcome === 'queued') invalidateLibrary({ areas: ['reviews'] });
        const notice = scrapeNotice(applied);
        showToast(t(notice.key, notice.params), notice.level);
        await reload();
      } catch (err) {
        showToast(getApiErrorMessage(err, t('series.toast.applyMetadataFailed')), 'error');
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
      await reSearchRequest.run(
        (signal) => searchScrapeCandidates(seriesId, { provider: searchProvider, q: modalSearchQuery, offset }, signal),
        {
          onSuccess: (data) => {
            if (data.results.length > 0) {
              setSearchResults(data.results);
              setSelectedSearchResult(data.results[0]);
              setSearchTotal(data.total);
              setNextOffset(data.next_offset);
              showToast(t('series.toast.searchFound', { count: data.results.length }), 'success');
            } else {
              setSearchResults([]);
              setSelectedSearchResult(null);
              setSearchTotal(0);
              setNextOffset(null);
              showToast(t('series.toast.searchNoResult'), 'error');
            }
          },
          onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.searchFailed')), 'error'),
          onSettled: () => setIsScraping(false),
        },
      );
    },
    [seriesId, searchProvider, modalSearchQuery, reSearchRequest, showToast, t],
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
    nextOffset,
    searchIdentification,
    identificationRevision,
    handleScrape,
    handleApplyMetadata,
    handleModalReSearch,
  };
}
