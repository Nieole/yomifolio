/**
 * 手动搜索会话（GLOSSARY「手动搜索」）：所有者在一个来源里为一个系列搜候选、挑中一条应用。挑中目录来源的条目
 * 即记为人工确认的识别，其它来源的条目形成提案；LLM 不开候选，直接生成提案。弹窗只读这个会话。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { OwnerIdentification, ScrapeCandidates, ScrapeResult, SeriesIdentification, SeriesMetadata, SeriesView, TagView } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useToast } from '../../components/ToastProvider';
import { useLatestRequest, type Load } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import type { LibraryChange } from '../../session/refreshHits';
import { identifyAsOwner, loadIdentification, ownerPickMessage } from '../identification/ownerPick';
import { isIdentificationSource } from '../identification/sources';
import { applyScrapedEntry, scrapeNotice, scrapeSeries, searchScrapeCandidates } from '../series-metadata/scrape';

/**
 * ManualSearchSeries 是搜索对象里的系列摘要，系列页的 SeriesView 与资料库卡片的 SeriesListItem 都满足它。
 * locked_fields 是已保存的锁定字段，编辑器里没保存的锁定切换不算。
 */
export type ManualSearchSeries = Pick<SeriesView, 'id' | 'name' | 'title' | 'summary' | 'publisher' | 'status' | 'rating' | 'locked_fields'>;

/**
 * ManualSearchSubject 是搜索对象：系列摘要与它现有的标签，弹窗拿它们与候选逐项对比。调用方手里没有标签时省略 tags，
 * 会话打开弹窗时随候选一起补拉。
 */
export interface ManualSearchSubject {
  series: ManualSearchSeries;
  tags?: TagView[];
}

/** ManualSearchOutcome 是一次应用的结局：记下的识别，或交去审核的结局（含 LLM 直接生成的提案）。 */
export type ManualSearchOutcome =
  | { kind: 'identified'; seriesId: number; result: OwnerIdentification }
  | { kind: 'proposed'; seriesId: number; result: ScrapeResult };

/** ManualSearchDialog 是弹窗读的那一面：搜索对象、查询、候选分页、选中项与弹窗里的三个动作。 */
export interface ManualSearchDialog {
  open: boolean;
  /** 搜索的来源键。 */
  source: string;
  series: ManualSearchSeries | null;
  tags: TagView[];
  /** 已保存的锁定字段。 */
  lockedFields: ReadonlySet<string>;
  /** 打开时系列的识别，弹窗据此提示撤换、标出排除候选；不是目录来源或读不到时为 null。 */
  identification: SeriesIdentification | null;
  query: string;
  setQuery: (query: string) => void;
  results: SeriesMetadata[];
  selected: SeriesMetadata | null;
  select: (entry: SeriesMetadata | null) => void;
  /** 当前这页从哪条开始，只在搜索成功后写入。 */
  offset: number;
  total: number;
  /** 下一页从哪条开始；没有能翻到的下一页时为 null。 */
  nextOffset: number | null;
  /** 有搜索或应用在飞。 */
  busy: boolean;
  /** search 按当前查询从 offset 起重搜；查询为空白时不发请求。 */
  search: (offset?: number) => Promise<void>;
  /** apply 应用挑中的条目，成功才关弹窗；失败时弹窗与选中项保留。 */
  apply: (entry: SeriesMetadata) => Promise<void>;
  close: () => void;
}

export interface ManualSearch extends ManualSearchDialog {
  /** start 以系列标题（没有就用名字）在 source 里搜第一页，成功后打开弹窗；LLM 不开弹窗，直接生成提案。 */
  start: (subject: ManualSearchSubject, source: string) => Promise<void>;
}

export interface UseManualSearchOptions {
  /** 应用成功后调用，调用方据此刷新自己的投影。 */
  onOutcome: (outcome: ManualSearchOutcome) => void;
}

// 不经挑选、直接生成提案的来源。
const MODEL_SOURCE = 'llm';

type CandidatePage = Pick<ScrapeCandidates, 'results' | 'offset' | 'total' | 'next_offset'>;

const NO_CANDIDATES: CandidatePage = { results: [], offset: 0, total: 0, next_offset: null };

const REVIEWS: LibraryChange = { areas: ['reviews'] };

// Target 是弹窗打开着的那次搜索：对象（标签已补齐）、来源与打开时的识别。弹窗开着就有，关上就清掉。
interface Target {
  subject: Required<ManualSearchSubject>;
  source: string;
  identification: SeriesIdentification | null;
}

// loadSeriesTags 补拉系列现有的标签。标签只给弹窗的对比列用，读不到时照样打开、按没有标签对比。
function loadSeriesTags(seriesId: number, signal: AbortSignal): Promise<TagView[]> {
  return sendJSON<TagView[]>('GET', `/api/series/${seriesId}/tags`, { signal }).catch(() => []);
}

/** useManualSearch 持有一次手动搜索会话；搜索只认最新一次，写经写动词并声明 reviews 失效。 */
export function useManualSearch({ onOutcome }: UseManualSearchOptions): ManualSearch {
  const { t } = useI18n();
  const { showToast } = useToast();
  const request = useLatestRequest();
  const outcomeHandler = useRef(onOutcome);
  outcomeHandler.current = onOutcome;

  const [target, setTarget] = useState<Target | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<CandidatePage>(NO_CANDIDATES);
  const [selected, setSelected] = useState<SeriesMetadata | null>(null);
  const [searching, setSearching] = useState(false);
  const [writing, setWriting] = useState(false);

  const land = useCallback((next: CandidatePage) => {
    setPage(next);
    setSelected(next.results[0] ?? null);
  }, []);

  const searchFailed = useCallback((err: unknown) => showToast(getApiErrorMessage(err, t('series.toast.searchFailed')), 'error'), [showToast, t]);

  const close = useCallback(() => {
    request.invalidate();
    setSearching(false);
    setTarget(null);
    setPage(NO_CANDIDATES);
    setSelected(null);
  }, [request]);

  // commit 发一次应用：提交成功即广播 reviews 失效（只有入队的提案和记下的识别改动审核队列），按结局提示并交给调用方。
  const commit = useCallback(
    async (load: Load<ManualSearchOutcome>, failedKey: string, closesDialog: boolean) => {
      setWriting(true);
      await request.write(load, {
        invalidates: (outcome) => (outcome.kind === 'identified' || outcome.result.outcome === 'queued' ? REVIEWS : null),
        onSuccess: (outcome) => {
          if (closesDialog) close();
          if (outcome.kind === 'identified') {
            const message = ownerPickMessage(outcome.result);
            showToast(t(message.key, message.params), 'success');
          } else {
            const notice = scrapeNotice(outcome.result);
            showToast(t(notice.key, notice.params), notice.level);
          }
          outcomeHandler.current(outcome);
        },
        onError: (err) => showToast(getApiErrorMessage(err, t(failedKey)), 'error'),
        onSettled: () => setWriting(false),
      });
    },
    [request, close, showToast, t],
  );

  const start = useCallback(
    async (subject: ManualSearchSubject, source: string) => {
      const seriesId = subject.series.id;
      if (source === MODEL_SOURCE) {
        await commit(
          async (signal) => ({ kind: 'proposed', seriesId, result: await scrapeSeries(seriesId, source, signal) }),
          'series.toast.scrapeFailed',
          false,
        );
        return;
      }
      const keyword = subject.series.title || subject.series.name;
      setSearching(true);
      await request.run(
        (signal) => Promise.all([
          keyword.trim() ? searchScrapeCandidates(seriesId, { provider: source, q: keyword, offset: 0 }, signal) : Promise.resolve(NO_CANDIDATES),
          isIdentificationSource(source) ? loadIdentification(seriesId, signal) : Promise.resolve(null),
          subject.tags ? Promise.resolve(subject.tags) : loadSeriesTags(seriesId, signal),
        ]),
        {
          onSuccess: ([candidates, identification, tags]) => {
            setTarget({ subject: { series: subject.series, tags }, source, identification });
            setQuery(keyword);
            land(candidates);
          },
          onError: searchFailed,
          onSettled: () => setSearching(false),
        },
      );
    },
    [commit, request, land, searchFailed],
  );

  const search = useCallback(
    async (offset = 0) => {
      if (!target || !query.trim()) return;
      setSearching(true);
      await request.run(
        (signal) => searchScrapeCandidates(target.subject.series.id, { provider: target.source, q: query, offset }, signal),
        { onSuccess: land, onError: searchFailed, onSettled: () => setSearching(false) },
      );
    },
    [target, query, request, land, searchFailed],
  );

  const apply = useCallback(
    async (entry: SeriesMetadata) => {
      if (!target) return;
      const { source } = target;
      const seriesId = target.subject.series.id;
      if (isIdentificationSource(source)) {
        await commit(
          async (signal) => ({ kind: 'identified', seriesId, result: await identifyAsOwner(seriesId, source, entry, signal) }),
          'identification.pick.failed',
          true,
        );
        return;
      }
      await commit(
        async (signal) => ({ kind: 'proposed', seriesId, result: await applyScrapedEntry(seriesId, source, entry, signal) }),
        'series.toast.applyMetadataFailed',
        true,
      );
    },
    [target, commit],
  );

  const lockedFields = useMemo(
    () => new Set(target?.subject.series.locked_fields?.split(',').filter(Boolean) ?? []),
    [target],
  );

  return useMemo(
    () => ({
      open: target !== null,
      source: target?.source ?? '',
      series: target?.subject.series ?? null,
      tags: target?.subject.tags ?? [],
      lockedFields,
      identification: target?.identification ?? null,
      query,
      setQuery,
      results: page.results,
      selected,
      select: setSelected,
      offset: page.offset,
      total: page.total,
      nextOffset: page.next_offset,
      busy: searching || writing,
      start,
      search,
      apply,
      close,
    }),
    [target, lockedFields, query, page, selected, searching, writing, start, search, apply, close],
  );
}
