/**
 * 刮削的请求与结局解读：向来源搜候选、把挑中的条目交去审核、让来源直接生成提案、把服务端的刮削结局翻成提示，
 * 都只在这里写一份。
 */

import { sendJSON } from '../../api/http';
import type { ScrapeCandidates, ScrapeRequest, ScrapeResult, SeriesMetadata } from '../../api/generated';

/**
 * searchScrapeCandidates 向来源搜系列的候选。不给 q 时后端按系列标题搜，不给 offset 时从第一条起。
 * 经取数原语调用时传入它给的 signal。
 */
export function searchScrapeCandidates(
  seriesId: number | string,
  params: { provider: string; q?: string; offset?: number },
  signal?: AbortSignal,
): Promise<ScrapeCandidates> {
  return sendJSON<ScrapeCandidates>('GET', `/api/series/${seriesId}/scrape-search`, { query: params, signal });
}

/** applyScrapedEntry 把从 provider 挑中的条目交去审核，答复服务端的结局。 */
export function applyScrapedEntry(seriesId: number | string, provider: string, entry: SeriesMetadata, signal?: AbortSignal): Promise<ScrapeResult> {
  return sendJSON<ScrapeResult>('POST', `/api/series/${seriesId}/scrape-apply`, { query: { provider }, body: entry, signal });
}

/** scrapeSeries 让 provider 不经挑选直接为系列生成提案（LLM 走这条），答复服务端的结局。 */
export function scrapeSeries(seriesId: number | string, provider: string, signal?: AbortSignal): Promise<ScrapeResult> {
  return sendJSON<ScrapeResult>('POST', `/api/series/${seriesId}/scrape`, { body: { provider } satisfies ScrapeRequest, signal });
}

/** ScrapeNotice 是一次刮削之后给用户的提示：文案键、参数与提示级别。 */
export interface ScrapeNotice {
  key: string;
  params?: Record<string, unknown>;
  level: 'success' | 'error';
}

/**
 * scrapeNotice 按结局选提示。没入队的几种原因各说各的：此前拒绝过的要提示可以强制重新加入，
 * 不能笼统说成「队列里已有相同记录」，否则误拒之后就是死胡同。只有来源什么都没找到算失败。
 */
export function scrapeNotice(result: ScrapeResult): ScrapeNotice {
  switch (result.outcome) {
    case 'queued':
      return { key: 'series.toast.metadataReviewQueued', params: { count: result.field_count }, level: 'success' };
    case 'duplicate_ignored':
      return { key: 'series.toast.scrapeDuplicate', level: 'success' };
    case 'no_changes':
      return { key: 'series.toast.noMetadataReviewChanges', level: 'success' };
    case 'all_locked':
      return { key: 'series.toast.scrapeAllLocked', level: 'success' };
    case 'rejected_before':
      return { key: 'series.toast.scrapeRejectedBefore', level: 'success' };
    case 'not_found':
      return { key: 'series.toast.metadataNotFound', level: 'error' };
  }
}
