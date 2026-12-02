/**
 * 刮削的请求与结局解读：系列页与书架各有一份搜索弹窗状态，向来源搜候选、把挑中的条目交去审核、
 * 把服务端的刮削结局翻成提示都只在这里写一份。
 */

import { csrfHeaders, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import type { ScrapeCandidates, ScrapeResult, SeriesMetadata } from '../../api/generated';

/**
 * searchScrapeCandidates 向来源搜系列的候选。不给 q 时后端按系列标题搜，不给 offset 时从第一条起。
 * 经取数原语调用时传入它给的 signal，否则按 REQUEST_TIMEOUT_MS 超时。
 */
export async function searchScrapeCandidates(
  seriesId: number | string,
  params: { provider: string; q?: string; offset?: number },
  signal: AbortSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS),
): Promise<ScrapeCandidates> {
  const res = await fetch(`/api/series/${seriesId}/scrape-search${query(params)}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as ScrapeCandidates;
}

/** applyScrapedEntry 把从 provider 挑中的条目交去审核，答复服务端的结局。 */
export async function applyScrapedEntry(seriesId: number | string, provider: string, entry: SeriesMetadata): Promise<ScrapeResult> {
  const res = await fetch(`/api/series/${seriesId}/scrape-apply${query({ provider })}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
    body: JSON.stringify(entry),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return (await res.json()) as ScrapeResult;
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
