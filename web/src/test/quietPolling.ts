/**
 * 让 findBy* / waitFor 轮询途中落空的检查不再把整棵 DOM 序列化进报错。由 vitest 全局 setup 装上；
 * node 环境里没有 document，什么都不做，连 testing-library 也不加载。
 */

if (typeof document !== 'undefined') {
  const { configure, getConfig } = await import('@testing-library/dom');
  const dumpDom = getConfig().getElementError;
  configure({
    // 默认实现每落空一次就把整棵 DOM 美化成字符串塞进报错，而轮询期间这些报错全被丢弃。检查与 React
    // 渲染挤在同一条线程上：页面越大、机器越忙，这些白算的报错越快耗光等待期限，页面其实还没渲染完。
    // testing-library 只在轮询检查期间置起私有标记 `_disableExpensiveErrorDiagnostics`，这里只在它为真时
    // 省掉 DOM；同步查询落空与等待超时的报错照旧带完整 DOM。标记哪天没了，退回的就是默认行为。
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
