/**
 * @vitest-environment jsdom
 *
 * 守提示的自动消失：挂着时过一会儿自己消失；卸载时不留下待触发的定时器。留下的话，定时器在测试环境
 * 拆掉之后才触发，vitest 报 unhandled error（`window is not defined`），用例全过却整轮标红。
 */

import { StrictMode, useEffect, useRef } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ToastProvider, useToast } from './ToastProvider';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function ToastButton() {
  const { showToast } = useToast();
  return <button type="button" onClick={() => showToast('已保存')}>保存</button>;
}

function renderPage() {
  return render(<ToastProvider><ToastButton /></ToastProvider>);
}

it('提示过一会儿自己消失', () => {
  vi.useFakeTimers();
  renderPage();

  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(screen.getByText('已保存')).toBeTruthy();
  act(() => { vi.advanceTimersByTime(3200); });

  expect(screen.queryByText('已保存')).toBeNull();
});

// 挂载时就提示一次，比如普通用户直接输地址进了管理页。
function NoticeOnMount() {
  const { showToast } = useToast();
  const notified = useRef(false);
  useEffect(() => {
    if (notified.current) return;
    notified.current = true;
    showToast('需要管理员权限', 'error');
  }, [showToast]);
  return null;
}

it('StrictMode 先拆再装之后，挂载时弹的提示照样到点消失', () => {
  vi.useFakeTimers();
  render(<StrictMode><ToastProvider><NoticeOnMount /></ToastProvider></StrictMode>);
  expect(screen.getByText('需要管理员权限')).toBeTruthy();

  act(() => { vi.advanceTimersByTime(3200); });

  expect(screen.queryByText('需要管理员权限')).toBeNull();
});

it('卸载时清掉还没到点的消失定时器', () => {
  vi.useFakeTimers();
  const view = renderPage();
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));

  view.unmount();

  expect(vi.getTimerCount()).toBe(0);
});

it('没有 ToastProvider 时 showToast 在多次渲染之间是同一个，放进 effect 依赖不会让 effect 反复重跑', () => {
  const { result, rerender } = renderHook(() => useToast());
  const first = result.current.showToast;

  rerender();

  expect(result.current.showToast).toBe(first);
});
