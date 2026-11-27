import { useCallback, useRef, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { csrfHeaders, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import type { OwnerIdentification, SeriesIdentification } from '../../../api/generated';
import { identifyAsOwner, loadIdentification } from '../../../features/identification/ownerPick';
import { isIdentificationSource } from '../../../features/identification/sources';
import type { MetaTag, SearchResult, Series as DetailSeries } from '../../series-detail/types';
import type { Series } from '../types';

interface ScrapeSearchResponse {
  results?: SearchResult[];
  total?: number;
}

interface ScrapeApplyResponse {
  queued?: boolean;
  outcome?: string;
  message?: string;
}

async function fetchSeriesDetail(seriesId: number): Promise<DetailSeries> {
  const res = await fetch(`/api/series/${seriesId}`, { headers: localeHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  await throwIfNotOk(res);
  return (await res.json()) as DetailSeries;
}

async function fetchSeriesTags(seriesId: number): Promise<MetaTag[]> {
  const res = await fetch(`/api/series/${seriesId}/tags`, { headers: localeHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  await throwIfNotOk(res);
  return (await res.json()) as MetaTag[];
}

async function searchCandidates(seriesId: number, provider: string, q: string, offset: number): Promise<ScrapeSearchResponse> {
  const res = await fetch(`/api/series/${seriesId}/scrape-search${query({ provider, q, offset })}`, {
    headers: localeHeaders(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return (await res.json()) as ScrapeSearchResponse;
}

interface UseSeriesScrapingParams {
  /** 挑中的结果已加入审核队列（来源不能记为识别时）。 */
  onSuccess: (seriesId: number) => void;
  onError: (msg: string) => void;
  /** 挑中的目录来源条目已记为人工确认的识别；参数是服务端的权威结果。 */
  onIdentified: (seriesId: number, result: OwnerIdentification) => void;
}

interface UseSeriesScrapingResult {
  scrapeProvider: string;
  scrapeModalSearchQuery: string;
  showScrapeModal: boolean;
  scrapeSearchResults: SearchResult[];
  selectedScrapeResult: SearchResult | null;
  scrapeTotal: number;
  scrapeOffset: number;
  isScraping: boolean;
  scrapingSeries: Series | null;
  scrapeSeriesDetail: DetailSeries | null;
  scrapeCurrentTags: MetaTag[];
  scrapeLockedFields: Set<string>;
  /** 弹窗所指系列的识别；不是目录来源或读不到时为 null。 */
  scrapeIdentification: SeriesIdentification | null;
  scrapeMenuOpenId: number | null;
  setScrapeMenuOpenId: (id: number | null) => void;
  setScrapeModalSearchQuery: (value: string) => void;
  setSelectedScrapeResult: (value: SearchResult | null) => void;
  closeScrapeModal: () => void;
  startScrape: (series: Series, providerKey: string) => Promise<void>;
  reSearch: (offset?: number) => Promise<void>;
  applyScrape: (metadata: Record<string, unknown>) => Promise<void>;
}

export function useSeriesScraping({ onSuccess, onError, onIdentified }: UseSeriesScrapingParams): UseSeriesScrapingResult {
  const invalidateLibrary = useLibraryInvalidation();
  const [scrapeProvider, setScrapeProvider] = useState('');
  const [scrapeModalSearchQuery, setScrapeModalSearchQuery] = useState('');
  const [showScrapeModal, setShowScrapeModal] = useState(false);
  const [scrapeSearchResults, setScrapeSearchResults] = useState<SearchResult[]>([]);
  const [selectedScrapeResult, setSelectedScrapeResult] = useState<SearchResult | null>(null);
  const [scrapeTotal, setScrapeTotal] = useState(0);
  const [scrapeOffset, setScrapeOffset] = useState(0);
  const [isScraping, setIsScraping] = useState(false);
  const [scrapingSeries, setScrapingSeries] = useState<Series | null>(null);
  const [scrapeSeriesDetail, setScrapeSeriesDetail] = useState<DetailSeries | null>(null);
  const [scrapeCurrentTags, setScrapeCurrentTags] = useState<MetaTag[]>([]);
  const [scrapeLockedFields, setScrapeLockedFields] = useState<Set<string>>(new Set());
  const [scrapeIdentification, setScrapeIdentification] = useState<SeriesIdentification | null>(null);
  const [scrapeMenuOpenId, setScrapeMenuOpenId] = useState<number | null>(null);
  // 取候选的世代号，startScrape 与 reSearch 共用：只有最新一次取到的结果可以写进弹窗状态。
  // 资料库页只禁用发起刮削的那张卡片，A 的请求在飞时用户仍可对 B 再点一次；A 迟到的响应
  // 若写了进来，弹窗就指向 B 而候选与对比列是 A 的，用户应用后会给 B 生成一条属于 A 的提案。
  const latestRequestIDRef = useRef(0);

  const closeScrapeModal = useCallback(() => {
    setShowScrapeModal(false);
    setScrapeSearchResults([]);
    setSelectedScrapeResult(null);
    setScrapingSeries(null);
    setScrapeSeriesDetail(null);
    setScrapeIdentification(null);
  }, []);

  const startScrape = useCallback(
    async (series: Series, providerKey: string) => {
      const requestID = latestRequestIDRef.current + 1;
      latestRequestIDRef.current = requestID;
      setScrapeMenuOpenId(null);
      setScrapingSeries(series);
      setScrapeProvider(providerKey);
      setScrapeModalSearchQuery(series.title?.Valid ? series.title.String : series.name);
      setIsScraping(true);
      try {
        const [detail, tags, search, identification] = await Promise.all([
          fetchSeriesDetail(series.id),
          fetchSeriesTags(series.id).catch(() => [] as MetaTag[]),
          searchCandidates(series.id, providerKey, series.title?.Valid ? series.title.String : series.name, 0),
          isIdentificationSource(providerKey) ? loadIdentification(series.id) : Promise.resolve(null),
        ]);
        if (requestID !== latestRequestIDRef.current) return;
        setScrapeSeriesDetail(detail);
        setScrapeIdentification(identification);
        setScrapeCurrentTags(tags || []);
        // locked_fields 已包含在 series 详情里（逗号分隔），与详情页解析方式一致，
        // 无需再请求独立的 /locked-fields 端点（该端点不存在，会产生 404）。
        const lockedRaw = detail?.locked_fields;
        const lockedList = lockedRaw?.Valid && lockedRaw.String ? lockedRaw.String.split(',') : [];
        setScrapeLockedFields(new Set(lockedList));
        setScrapeSearchResults(search?.results || []);
        setScrapeTotal(search?.total || 0);
        setScrapeOffset(0);
        setShowScrapeModal(true);
      } catch (err) {
        if (requestID !== latestRequestIDRef.current) return;
        console.error('Failed to start scrape', err);
        onError('series.toast.scrapeFailed');
      } finally {
        if (requestID === latestRequestIDRef.current) setIsScraping(false);
      }
    },
    [onError],
  );

  const reSearch = useCallback(
    async (offset = 0) => {
      if (!scrapingSeries) return;
      const requestID = latestRequestIDRef.current + 1;
      latestRequestIDRef.current = requestID;
      setIsScraping(true);
      try {
        const search = await searchCandidates(scrapingSeries.id, scrapeProvider, scrapeModalSearchQuery, offset);
        if (requestID !== latestRequestIDRef.current) return;
        setScrapeSearchResults(search?.results || []);
        setScrapeTotal(search?.total || 0);
        setScrapeOffset(offset);
      } catch (err) {
        if (requestID !== latestRequestIDRef.current) return;
        console.error('Re-search failed', err);
        onError('series.toast.scrapeFailed');
      } finally {
        if (requestID === latestRequestIDRef.current) setIsScraping(false);
      }
    },
    [scrapingSeries, scrapeProvider, scrapeModalSearchQuery, onError],
  );

  const applyScrape = useCallback(
    async (metadata: Record<string, unknown>) => {
      if (!scrapingSeries) return;
      setIsScraping(true);
      // 目录来源的条目挑中即记为人工确认的识别，按识别策略补充；记不下来时弹窗留着，让人重试或改挑。
      if (isIdentificationSource(scrapeProvider)) {
        try {
          const out = await identifyAsOwner(scrapingSeries.id, scrapeProvider, metadata);
          onIdentified(scrapingSeries.id, out);
          closeScrapeModal();
        } catch (err) {
          console.error('Owner identification failed', err);
          onError('identification.pick.failed');
        } finally {
          setIsScraping(false);
        }
        return;
      }
      try {
        const res = await fetch(`/api/series/${scrapingSeries.id}/scrape-apply${query({ provider: scrapeProvider })}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify(metadata),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        const applied = (await res.json()) as ScrapeApplyResponse | null;
        // 不入队（queued=false）的原因必须按 outcome 分别提示：已被拒绝过、字段全被锁、无变更，
        // 都不能笼统说成「队列里已有相同记录」。
        if (applied?.queued === false) {
          const outcome = applied?.outcome;
          if (outcome === 'rejected_before') {
            onError('series.toast.scrapeRejectedBefore');
          } else if (outcome === 'all_locked') {
            onError('series.toast.scrapeAllLocked');
          } else if (outcome === 'no_changes') {
            onError('series.toast.noMetadataReviewChanges');
          } else {
            onError('series.toast.scrapeDuplicate');
          }
        } else {
          if (applied?.queued || applied?.outcome === 'queued') invalidateLibrary({ areas: ['reviews'] });
          onSuccess(scrapingSeries.id);
        }
        closeScrapeModal();
      } catch (err) {
        console.error('Apply scrape failed', err);
        onError('series.toast.applyMetadataFailed');
      } finally {
        setIsScraping(false);
      }
    },
    [scrapingSeries, scrapeProvider, onSuccess, onIdentified, closeScrapeModal, onError, invalidateLibrary],
  );

  return {
    scrapeProvider,
    scrapeModalSearchQuery,
    showScrapeModal,
    scrapeSearchResults,
    selectedScrapeResult,
    scrapeTotal,
    scrapeOffset,
    isScraping,
    scrapingSeries,
    scrapeSeriesDetail,
    scrapeCurrentTags,
    scrapeLockedFields,
    scrapeIdentification,
    scrapeMenuOpenId,
    setScrapeMenuOpenId,
    setScrapeModalSearchQuery,
    setSelectedScrapeResult,
    closeScrapeModal,
    startScrape,
    reSearch,
    applyScrape,
  };
}
