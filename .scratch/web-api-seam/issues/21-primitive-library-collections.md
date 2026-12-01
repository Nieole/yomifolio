# 21: 原语铺开：书架、合集、阅读清单与编排

**What to build:** 在书架、合集、阅读清单、编排与资料库管理里快速切换，旧请求的结果不再盖到新视图上。切换账号后，这些页面的迟到响应不再弹 toast。阅读清单的系列搜索里，被新输入打断的旧搜索静默放弃，真正超时的才提示超时。

这是取数原语的 migrate 批次。原语由 03 落地，本票把这些区域里手写的生命周期换成它；会话版 hook 的删除留给 24。

上下文见本目录 `spec.md`「取数生命周期原语」与 mm-adr-0020。

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] 以下位置手写的世代号或计数 ref、effect 里的 `let active`/`cancelled`、两个旧 `useLatestRequest` 的使用，全部改用原语：
  - 书架：`useLibrarySeries`、`useLibraryFilterOptions`、`useSmartFilters`、`useSeriesScraping`；
  - 合集：合集页、`useCollectionSeries`；
  - 阅读清单页；
  - 编排：编排页、`FranchiseRepairStatus`；
  - 资料库管理：`useLibraryManagement`、`DeleteLibraryDialog`；
  - 外部库：`useExternalLibrary`。
- [ ] 阅读清单系列搜索里的 AbortController、定时器与 `timedOut` 标记删除，改用原语的「超时 / 被打断」归类。
- [ ] 这些位置为塞刷新水位加的 `exhaustive-deps` 豁免删除，改为向原语声明刷新作用域。
- [ ] 调用处照旧直接写 `fetch`。
- [ ] 现有的切换竞态测试照旧通过；阅读清单搜索补一条「超时提示、打断静默」的测试。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
