/**
 * 无限滚动测试用的 IntersectionObserver 替身：哨兵在不在视口里由测试说了算，用法见 fakeIntersectionObserver。
 */

import { act } from '@testing-library/react';
import { onTestFinished, vi } from 'vitest';

export interface FakeIntersection {
  /**
   * 被观察的目标此刻是否在视口里。为 true 时，此后每次 observe 都像浏览器一样补发一次初始通知：在微任务里发，
   * 也就是 React 提交之后、passive effect 之前，正是真实浏览器可能派发它的那个缝。
   */
  visible: boolean;
  /** scrollIntoView 让此刻仍被观察的目标都进入视口，并在 act 里通知它们的观察者。 */
  scrollIntoView(): Promise<void>;
}

/**
 * fakeIntersectionObserver 把全局 IntersectionObserver 换成替身，测试结束时换回。只能在 test 或 beforeEach 里调用。
 *
 *     const viewport = fakeIntersectionObserver();
 *     await viewport.scrollIntoView();   // 用户滚到哨兵
 *     viewport.visible = true;           // 列表短到哨兵一直在视口里：每次重新 observe 都会收到通知
 */
export function fakeIntersectionObserver(): FakeIntersection {
  const live = new Set<FakeObserver>();
  const state = { visible: false };

  class FakeObserver implements IntersectionObserver {
    readonly root: Element | Document | null;
    readonly rootMargin: string;
    readonly scrollMargin = '';
    readonly thresholds: readonly number[] = [];
    private readonly callback: IntersectionObserverCallback;
    readonly targets = new Set<Element>();

    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
      this.callback = callback;
      this.root = options.root ?? null;
      this.rootMargin = options.rootMargin ?? '';
    }

    observe(target: Element) {
      this.targets.add(target);
      live.add(this);
      if (!state.visible) return;
      queueMicrotask(() => {
        if (this.targets.has(target)) this.notify([target]);
      });
    }

    unobserve(target: Element) {
      this.targets.delete(target);
    }

    disconnect() {
      this.targets.clear();
      live.delete(this);
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }

    notify(targets: Element[]) {
      this.callback(targets.map((target) => ({ isIntersecting: true, target }) as IntersectionObserverEntry), this);
    }
  }

  const previous = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  onTestFinished(() => {
    vi.stubGlobal('IntersectionObserver', previous);
  });

  return {
    get visible() {
      return state.visible;
    },
    set visible(value: boolean) {
      state.visible = value;
    },
    async scrollIntoView() {
      await act(async () => {
        for (const observer of [...live]) observer.notify([...observer.targets]);
      });
    },
  };
}
