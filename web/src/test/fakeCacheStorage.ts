/**
 * 离线存储的测试替身：Cache Storage 里离线代码与 Service Worker 用到的那一小块契约。localStorage 用 jsdom 自带的，
 * 离线代码因此整段真跑，不必替掉 offlineReader。
 */

import { onTestFinished, vi } from 'vitest';

/** FakeCache 是一个 Cache：按请求地址存应答。 */
export class FakeCache {
  entries = new Map<string, unknown>();

  async put(request: Request, response: unknown) {
    this.entries.set(request.url, response);
  }

  async keys() {
    return Array.from(this.entries.keys()).map((url) => new Request(url));
  }

  // ignoreSearch 按路径命中：Service Worker 读页图时正是这样，换了画质的同一页仍能离线读。
  async match(request: Request | string, options?: { ignoreSearch?: boolean }) {
    const url = typeof request === 'string' ? request : request.url;
    if (this.entries.has(url)) return this.entries.get(url);
    if (!options?.ignoreSearch) return undefined;
    const path = new URL(url).pathname;
    for (const [key, value] of this.entries) {
      if (new URL(key).pathname === path) return value;
    }
    return undefined;
  }

  async delete(request: Request | string) {
    const url = typeof request === 'string' ? request : request.url;
    return this.entries.delete(url);
  }
}

/**
 * stubCacheStorage 装上只有一个 FakeCache 的 caches 与一个 Service Worker，离线代码因此认为浏览器支持离线阅读；
 * 返回那个 FakeCache。`caches.delete` 真的清空它：换用户、清空全部时字节在不在，判据就落在它上面。
 *
 * 只能在 test 或 beforeEach 里调用：Service Worker 在测试结束时卸下，caches 照常由调用方的 vi.unstubAllGlobals() 卸下。
 */
export function stubCacheStorage(): FakeCache {
  const cache = new FakeCache();
  vi.stubGlobal('caches', {
    open: async () => cache,
    delete: async () => {
      cache.entries.clear();
      return true;
    },
    has: async () => true,
    keys: async () => [],
    match: async () => undefined,
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: async () => undefined },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });
  return cache;
}
