import { configure, getConfig } from '@testing-library/dom';

const dumpDom = getConfig().getElementError;

/**
 * 让 findBy* / waitFor 轮询途中落空的那些检查不再序列化整棵 DOM。
 *
 * 默认的 getElementError 每落空一次就把整棵 DOM 美化成字符串塞进报错，而轮询期间这些报错全被丢弃。
 * 检查与 React 渲染挤在同一条线程上：页面越大，轮询本身吃掉的 CPU 越多，机器一忙，等待期限就被
 * 这些白算的报错耗光，页面其实还没渲染完。轮询途中 testing-library 会置起私有标记
 * `_disableExpensiveErrorDiagnostics`，这里只在它为真时省掉 DOM；同步查询落空与等待超时的报错照旧
 * 带完整 DOM。标记哪天没了，退回的就是默认行为，不会丢诊断信息。
 */
export function quietPolling() {
  configure({
    getElementError(message, container) {
      if (!(getConfig() as { _disableExpensiveErrorDiagnostics?: boolean })._disableExpensiveErrorDiagnostics) {
        return dumpDom(message, container);
      }
      const error = new Error(message ?? '');
      error.name = 'TestingLibraryElementError';
      return error;
    },
  });
}
