import { useCallback, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { getApiErrorMessage, localeHeaders, throwIfNotOk } from '../../../api/http';
import { useI18n } from '../../../i18n/LocaleProvider';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import type { OwnerIdentification, ScrapeResult, SeriesIdentification, SeriesListItem, SeriesMetadata, SeriesView, TagView } from '../../../api/generated';
import { identifyAsOwner, loadIdentification } from '../../../features/identification/ownerPick';
import { isIdentificationSource } from '../../../features/identification/sources';
import { applyScrapedEntry, searchScrapeCandidates } from '../../../features/series-metadata/scrape';
import type { ManualSearchSeries } from '../../../features/manual-search/useManualSearch';

async function fetchSeriesDetail(seriesId: number, signal: AbortSignal): Promise<SeriesView> {
  const res = await fetch(`/api/series/info/${seriesId}`, { headers: localeHeaders(), signal });
  await throwIfNotOk(res);
  return (await res.json()) as SeriesView;
}

async function fetchSeriesTags(seriesId: number, signal: AbortSignal): Promise<TagView[]> {
  const res = await fetch(`/api/series/${seriesId}/tags`, { headers: localeHeaders(), signal });
  await throwIfNotOk(res);
  return (await res.json()) as TagView[];
}

interface UseSeriesScrapingParams {
  /** 挑中的条目交去审核之后（来源不能记为识别时）服务端的结局，书架按 scrapeNotice 提示。 */
  onApplied: (seriesId: number, result: ScrapeResult) => void;
  /** 失败时要提示的话：哪项操作失败，加上服务端给的原因（给了的话）。 */
  onError: (message: string) => void;
  /** 挑中的目录来源条目已记为人工确认的识别；参数是服务端的权威结果。 */
  onIdentified: (seriesId: number, result: OwnerIdentification) => void;
}

interface UseSeriesScrapingResult {
  scrapeProvider: string;
  scrapeModalSearchQuery: string;
  showScrapeModal: boolean;
  scrapeSearchResults: SeriesMetadata[];
  selectedScrapeResult: SeriesMetadata | null;
  scrapeTotal: number;
  scrapeOffset: number;
  /** 下一页从哪条开始；没有能翻到的下一页时为 null。 */
  scrapeNextOffset: number | null;
  isScraping: boolean;
  scrapingSeries: SeriesListItem | null;
  scrapeSeriesDetail: SeriesView | null;
  /** 弹窗对比列用的系列字段：读到详情就用详情，否则用书架卡片。 */
  scrapeSubject: ManualSearchSeries | null;
  scrapeCurrentTags: TagView[];
  scrapeLockedFields: Set<string>;
  /** 弹窗所指系列的识别；不是目录来源或读不到时为 null。 */
  scrapeIdentification: SeriesIdentification | null;
  scrapeMenuOpenId: number | null;
  setScrapeMenuOpenId: (id: number | null) => void;
  setScrapeModalSearchQuery: (value: string) => void;
  setSelectedScrapeResult: (value: SeriesMetadata | null) => void;
  closeScrapeModal: () => void;
  startScrape: (series: SeriesListItem, providerKey: string) => Promise<void>;
  reSearch: (offset?: number) => Promise<void>;
  applyScrape: (metadata: SeriesMetadata) => Promise<void>;
}

export function useSeriesScraping({ onApplied, onError, onIdentified }: UseSeriesScrapingParams): UseSeriesScrapingResult {
  const invalidateLibrary = useLibraryInvalidation();
  const { t } = useI18n();
  // 与系列页一样说出服务端按界面语言给的原因；断网、超时或意外错误没有原因，只说哪项操作失败。
  const failed = useCallback((key: string, err: unknown) => {
    const reason = getApiErrorMessage(err, '');
    onError(reason ? `${t(key)}: ${reason}` : t(key));
  }, [onError, t]);
  const [scrapeProvider, setScrapeProvider] = useState('');
  const [scrapeModalSearchQuery, setScrapeModalSearchQuery] = useState('');
  const [showScrapeModal, setShowScrapeModal] = useState(false);
  const [scrapeSearchResults, setScrapeSearchResults] = useState<SeriesMetadata[]>([]);
  const [selectedScrapeResult, setSelectedScrapeResult] = useState<SeriesMetadata | null>(null);
  const [scrapeTotal, setScrapeTotal] = useState(0);
  const [scrapeOffset, setScrapeOffset] = useState(0);
  const [scrapeNextOffset, setScrapeNextOffset] = useState<number | null>(null);
  const [isScraping, setIsScraping] = useState(false);
  const [scrapingSeries, setScrapingSeries] = useState<SeriesListItem | null>(null);
  const [scrapeSeriesDetail, setScrapeSeriesDetail] = useState<SeriesView | null>(null);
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
    async (series: SeriesListItem, providerKey: string) => {
      const searchQuery = series.title ?? series.name;
      setScrapeMenuOpenId(null);
      setScrapingSeries(series);
      setScrapeProvider(providerKey);
      setScrapeModalSearchQuery(searchQuery);
      setIsScraping(true);
      await candidatesRequest.run(
        (signal) => Promise.all([
          fetchSeriesDetail(series.id, signal),
          fetchSeriesTags(series.id, signal).catch(() => [] as TagView[]),
          searchScrapeCandidates(series.id, { provider: providerKey, q: searchQuery, offset: 0 }, signal),
          isIdentificationSource(providerKey) ? loadIdentification(series.id, signal) : Promise.resolve(null),
        ]),
        {
          onSuccess: ([detail, tags, search, identification]) => {
            setScrapeSeriesDetail(detail);
            setScrapeIdentification(identification);
            setScrapeCurrentTags(tags);
            // 锁定字段在系列详情里，逗号分隔，与详情页的解析方式一致。
            setScrapeLockedFields(new Set(detail.locked_fields ? detail.locked_fields.split(',') : []));
            setScrapeSearchResults(search.results);
            setScrapeTotal(search.total);
            setScrapeOffset(0);
            setScrapeNextOffset(search.next_offset);
            setShowScrapeModal(true);
          },
          onError: (err) => {
            console.error('Failed to start scrape', err);
            failed('series.toast.scrapeFailed', err);
          },
          onSettled: () => setIsScraping(false),
        },
      );
    },
    [candidatesRequest, failed],
  );

  const reSearch = useCallback(
    async (offset = 0) => {
      if (!scrapingSeries) return;
      setIsScraping(true);
      await candidatesRequest.run(
        (signal) => searchScrapeCandidates(scrapingSeries.id, { provider: scrapeProvider, q: scrapeModalSearchQuery, offset }, signal),
        {
          onSuccess: (search) => {
            setScrapeSearchResults(search.results);
            setScrapeTotal(search.total);
            setScrapeOffset(offset);
            setScrapeNextOffset(search.next_offset);
          },
          onError: (err) => {
            console.error('Re-search failed', err);
            failed('series.toast.scrapeFailed', err);
          },
          onSettled: () => setIsScraping(false),
        },
      );
    },
    [candidatesRequest, scrapingSeries, scrapeProvider, scrapeModalSearchQuery, failed],
  );

  const applyScrape = useCallback(
    async (metadata: SeriesMetadata) => {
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
          failed('identification.pick.failed', err);
        } finally {
          setIsScraping(false);
        }
        return;
      }
      try {
        const applied = await applyScrapedEntry(scrapingSeries.id, scrapeProvider, metadata);
        if (applied.outcome === 'queued') invalidateLibrary({ areas: ['reviews'] });
        onApplied(scrapingSeries.id, applied);
        closeScrapeModal();
      } catch (err) {
        console.error('Apply scrape failed', err);
        failed('series.toast.applyMetadataFailed', err);
      } finally {
        setIsScraping(false);
      }
    },
    [scrapingSeries, scrapeProvider, onApplied, onIdentified, closeScrapeModal, failed, invalidateLibrary],
  );

  const scrapeSubject: ManualSearchSeries | null = scrapeSeriesDetail ?? scrapingSeries;

  return {
    scrapeProvider,
    scrapeModalSearchQuery,
    showScrapeModal,
    scrapeSearchResults,
    selectedScrapeResult,
    scrapeTotal,
    scrapeOffset,
    scrapeNextOffset,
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
