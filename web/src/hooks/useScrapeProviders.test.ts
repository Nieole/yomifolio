/**
 * @vitest-environment jsdom
 *
 * 本文件守卫「刮削源列表不会被一次瞬时错误永久毒化」。
 *
 * 这个列表是全局缓存一次的（避免每个卡片都发一次请求），但失败分支不得写缓存：一次网络
 * 抖动或后端刚重启，空数组一旦被固化就是整个会话的答案——刮削菜单从此永远是空的，
 * 用户不刷新页面就再也刮不了元数据。
 */

import { afterEach, describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

import { fetchStub, networkError } from '../test/fetchStub';
import { __resetScrapeProvidersCacheForTest, loadScrapeProviders, useScrapeProviders } from './useScrapeProviders';

const PROVIDERS = '/api/metadata/providers';

afterEach(() => {
  __resetScrapeProvidersCacheForTest();
});

describe('loadScrapeProviders', () => {
  it('一次失败之后仍会重试，而不是把空结果固化下来', async () => {
    const stub = fetchStub().on('GET', PROVIDERS, networkError());

    await expect(loadScrapeProviders()).resolves.toEqual([]);

    // 第二次调用必须真的再发一次请求。若失败分支写了缓存，这里会直接命中缓存、
    // 请求次数停在 1，刮削菜单在整个会话里永远是空的。
    stub.on('GET', PROVIDERS, [{ id: 'bangumi', name: 'Bangumi', description: '' }]);
    await expect(loadScrapeProviders()).resolves.toHaveLength(1);
    expect(stub.requests('GET', PROVIDERS)).toHaveLength(2);
  });

  it('成功结果仍然只取一次', async () => {
    const stub = fetchStub().on('GET', PROVIDERS, [{ id: 'anilist', name: 'AniList', description: '' }]);

    await loadScrapeProviders();
    await loadScrapeProviders();
    // 缓存的意义就在这里：成功之后不该每个卡片都再问一遍。
    expect(stub.requests('GET', PROVIDERS)).toHaveLength(1);
  });

  it('后端返回非数组时按空列表处理并缓存', async () => {
    const stub = fetchStub().on('GET', PROVIDERS, { unexpected: true });

    await expect(loadScrapeProviders()).resolves.toEqual([]);
    await loadScrapeProviders();
    // 这是一个**明确的答案**（后端说没有源），与「请求失败」不同，可以缓存。
    expect(stub.requests('GET', PROVIDERS)).toHaveLength(1);
  });

  it('同时发起的读取共用一次请求', async () => {
    const stub = fetchStub().on('GET', PROVIDERS, [{ id: 'anilist', name: 'AniList', description: '' }]);

    const [first, second] = await Promise.all([loadScrapeProviders(), loadScrapeProviders()]);

    expect(first).toEqual([{ id: 'anilist', name: 'AniList', description: '' }]);
    expect(second).toEqual(first);
    expect(stub.requests('GET', PROVIDERS)).toHaveLength(1);
  });
});

describe('useScrapeProviders', () => {
  it('列出后端声明的刮削源，同一页上的两个菜单共用一次读取', async () => {
    const stub = fetchStub().on('GET', PROVIDERS, [{ id: 'anilist', name: 'AniList', description: '' }]);

    const first = renderHook(() => useScrapeProviders());
    const second = renderHook(() => useScrapeProviders());

    await waitFor(() => expect(first.result.current.map((p) => p.id)).toEqual(['anilist']));
    await waitFor(() => expect(second.result.current.map((p) => p.id)).toEqual(['anilist']));
    expect(stub.requests('GET', PROVIDERS)).toHaveLength(1);
  });
});
