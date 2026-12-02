/**
 * 本文件提供“可用刮削源列表”的前端读取，供系列页/资料库的刮削菜单动态渲染。
 * 源列表由后端 /api/metadata/providers 返回（AniList/MangaDex 恒有，MyAnimeList/Comic Vine 仅在配置密钥时出现），
 * 菜单必须从这份列表渲染，不能硬编码 provider id。列表全局缓存一次，避免每个卡片重复请求。
 */

import { useEffect, useState } from 'react';
import { localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../api/http';
import type { MetadataProvider } from '../api/generated';
import { useLatestRequest } from './useLatestRequest';

export type ScrapeProvider = MetadataProvider;

let cached: ScrapeProvider[] | null = null;
let inflight: Promise<ScrapeProvider[]> | null = null;

// loadScrapeProviders 导出供测试直接驱动缓存语义（组件层仍用 useScrapeProviders）。
export function loadScrapeProviders(): Promise<ScrapeProvider[]> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch('/api/metadata/providers', { headers: localeHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      .then(async (res) => {
        await throwIfNotOk(res);
        const data: unknown = await res.json();
        cached = Array.isArray(data) ? (data as ScrapeProvider[]) : [];
        return cached;
      })
      .catch(() => {
        // 失败时不写缓存：写了的话一次瞬时错误就会固化成整个会话的空结果，
        // 用户不刷新页面就再也刮不了元数据。
        return [];
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

// useScrapeProviders 返回后端声明的可用刮削源；首次挂载时拉取一次（结果全局缓存）。
// 这次读取由各个菜单共用，所以不接原语的 signal：一个菜单卸载不该中止别的菜单还在等的那次。
export function useScrapeProviders(): ScrapeProvider[] {
  const [providers, setProviders] = useState<ScrapeProvider[]>(cached ?? []);
  const request = useLatestRequest();
  useEffect(() => {
    void request.run(() => loadScrapeProviders(), { onSuccess: setProviders });
  }, [request]);
  return providers;
}

// __resetScrapeProvidersCacheForTest 清空模块级缓存。仅供测试使用：
// 缓存是模块级的，用例之间不隔离的话前一条的结果会渗进后一条。
export function __resetScrapeProvidersCacheForTest(): void {
  cached = null;
  inflight = null;
}
