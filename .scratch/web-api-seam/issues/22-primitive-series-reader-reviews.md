# 22: 原语铺开：系列详情其余部分、阅读器、洞察、识别与审核

**What to build:** 系列详情的关系与作品群面板、阅读器的进度指示、洞察面板、识别待办与审核页，快速切换时不再串数据；会话结束后的迟到响应不再弹 toast。

这是取数原语的 migrate 批次。原语由 03 落地；系列上下文本身已在 03、07 接入。

上下文见本目录 `spec.md`「取数生命周期原语」与 mm-adr-0020。

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] 以下位置手写的世代号或计数 ref、`let active`/`cancelled`、两个旧 `useLatestRequest` 的使用，全部改用原语：
  - 系列详情：`useSeriesRelations`、`SeriesFranchiseView`；
  - 阅读器：`useReaderProgressIndicator`；
  - 洞察：`useInsightPanel`；
  - 识别：`useEvidencePrefetch`、识别待办页、`PendingSeriesCard`；
  - 审核：AI 分组审核页、提案审核页；
  - 来源：`useScrapeProviders`。
- [ ] 页面图片缓存与离线阅读的取数不在本票范围，照旧。
- [ ] 这些位置为塞刷新水位加的 `exhaustive-deps` 豁免删除，改为声明刷新作用域。
- [ ] 调用处照旧直接写 `fetch`。
- [ ] 现有的竞态测试（`*SwitchRace*`、`*LateReport*` 一类）照旧通过。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
