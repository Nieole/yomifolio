import { useCallback, useMemo, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { csrfHeaders, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import type { NullFloat64, NullString } from '../../../api/contracts';
import type { OwnerIdentification, SeriesIdentification, TagView } from '../../../api/generated';
import { identifyAsOwner, loadIdentification } from '../../../features/identification/ownerPick';
import { isIdentificationSource } from '../../../features/identification/sources';
import { searchScrapeCandidates } from '../../series-detail/hooks/useSeriesScrape';
import type { SeriesSearchSubject } from '../../series-detail/SeriesSearchModal';
import type { SearchResult } from '../../series-detail/types';
import type { Series } from '../types';

interface ScrapeApplyResponse {
  queued?: boolean;
  outcome?: string;
  message?: string;
}

/** ShelfSeriesDetail 是书架读到的系列详情，空值是 {String, Valid} 的形状。 */
export interface ShelfSeriesDetail {
  id: number;
  name: string;
  title?: NullString;
  summary?: NullString;
  publisher?: NullString;
  status?: NullString;
  rating?: NullFloat64;
  locked_fields?: NullString;
}

async function fetchSeriesDetail(seriesId: number, signal: AbortSignal): Promise<ShelfSeriesDetail> {
  const res = await fetch(`/api/series/${seriesId}`, { headers: localeHeaders(), signal });
  await throwIfNotOk(res);
  return (await res.json()) as ShelfSeriesDetail;
}

async function fetchSeriesTags(seriesId: number, signal: AbortSignal): Promise<TagView[]> {
  const res = await fetch(`/api/series/${seriesId}/tags`, { headers: localeHeaders(), signal });
  await throwIfNotOk(res);
  return (await res.json()) as TagView[];
}

/** searchSubjectOf 把书架这一侧的系列换成刮削弹窗对比用的字段。 */
function searchSubjectOf(series: Omit<ShelfSeriesDetail, 'id'>): SeriesSearchSubject {
  const text = (value?: NullString) => (value?.Valid ? value.String : null);
  return {
    name: series.name,
    title: text(series.title),
    summary: text(series.summary),
    publisher: text(series.publisher),
    status: text(series.status),
    rating: series.rating?.Valid ? series.rating.Float64 : null,
  };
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
  scrapeSeriesDetail: ShelfSeriesDetail | null;
  /** 弹窗对比列用的系列字段：读到详情就用详情，否则用书架卡片。 */
  scrapeSubject: SeriesSearchSubject | null;
  scrapeCurrentTags: TagView[];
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
  const [scrapeSeriesDetail, setScrapeSeriesDetail] = useState<ShelfSeriesDetail | null>(null);
  const [scrapeCurrentTags, setScrapeCurrentTags] = useState<TagView[]>([]);
  const [scrapeLockedFields, setScrapeLockedFields] = useState<Set<string>>(new Set());
  const [scrapeIdentification, setScrapeIdentification] = useState<SeriesIdentification | null>(null);
  const [scrapeMenuOpenId, setScrapeMenuOpenId] = useState<number | null>(null);
  // 取候选由 startScrape 与 reSearch 共用这一条最新者胜：只有最新一次取到的结果可以写进弹窗状态。
  // 资料库页只禁用发起刮削的那张卡片，A 的请求在飞时用户仍可对 B 再点一次；A 迟到的响应
  // 若写了进来，弹窗就指向 B 而候选与对比列是 A 的，用户应用后会给 B 生成一条属于 A 的提案。
  const candidatesRequest = useLatestRequest();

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
      setScrapeMenuOpenId(null);
      setScrapingSeries(series);
      setScrapeProvider(providerKey);
      setScrapeModalSearchQuery(series.title?.Valid ? series.title.String : series.name);
      setIsScraping(true);
      await candidatesRequest.run(
        (signal) => Promise.all([
          fetchSeriesDetail(series.id, signal),
          fetchSeriesTags(series.id, signal).catch(() => [] as TagView[]),
          searchScrapeCandidates(series.id, { provider: providerKey, q: series.title?.Valid ? series.title.String : series.name, offset: 0 }, signal),
          isIdentificationSource(providerKey) ? loadIdentification(series.id, signal) : Promise.resolve(null),
        ]),
        {
          onSuccess: ([detail, tags, search, identification]) => {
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
          },
          onError: (err) => {
            console.error('Failed to start scrape', err);
            onError('series.toast.scrapeFailed');
          },
          onSettled: () => setIsScraping(false),
        },
      );
    },
    [candidatesRequest, onError],
  );

  const reSearch = useCallback(
    async (offset = 0) => {
      if (!scrapingSeries) return;
      setIsScraping(true);
      await candidatesRequest.run(
        (signal) => searchScrapeCandidates(scrapingSeries.id, { provider: scrapeProvider, q: scrapeModalSearchQuery, offset }, signal),
        {
          onSuccess: (search) => {
            setScrapeSearchResults(search?.results || []);
            setScrapeTotal(search?.total || 0);
            setScrapeOffset(offset);
          },
          onError: (err) => {
            console.error('Re-search failed', err);
            onError('series.toast.scrapeFailed');
          },
          onSettled: () => setIsScraping(false),
        },
      );
    },
    [candidatesRequest, scrapingSeries, scrapeProvider, scrapeModalSearchQuery, onError],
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

  const shown = scrapeSeriesDetail ?? scrapingSeries;
  const scrapeSubject = useMemo(() => (shown ? searchSubjectOf(shown) : null), [shown]);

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
    scrapeSubject,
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
