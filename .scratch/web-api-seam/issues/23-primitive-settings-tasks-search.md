# 23: 原语铺开：设置、任务中心、日志、迁移弹窗与全局搜索

**What to build:** 管理员在全局搜索里连续输入时，被打断的旧搜索静默放弃，真正超时的才提示超时。任务中心、日志、迁移与恢复弹窗、各设置页切换时不再串数据，会话结束后的迟到响应不再弹 toast。

这是取数原语的 migrate 批次。原语由 03 落地。

上下文见本目录 `spec.md`「取数生命周期原语」与 mm-adr-0020。

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] 以下位置手写的世代号或计数 ref、`let active`/`cancelled`、两个旧 `useLatestRequest` 的使用，全部改用原语：
  - 全局搜索：`useGlobalSearch`；
  - 迁移与恢复：迁移弹窗（含其中 4 处 `let active`）、恢复弹窗、`useRelocationOperation`；
  - 任务中心：`useTaskObservation`（含其中 4 个计数 ref）；
  - 日志页；
  - 设置：MCP 设置页、`useOperationCleanups`、`ConnectionTestingProvider`、`useSettingsMaintenance`、`SettingsEditorProvider`、`KOReaderProvider`。
- [ ] 全局搜索里的 AbortController、定时器与 `timedOut` 标记删除，改用原语的「超时 / 被打断」归类。
- [ ] 运行推送与会话恢复的订阅不变，只替换取数部分。
- [ ] 这些位置为塞刷新水位加的 `exhaustive-deps` 豁免删除。
- [ ] 调用处照旧直接写 `fetch`。
- [ ] 现有的任务中心、全局搜索、迁移弹窗测试照旧通过；全局搜索补一条「超时提示、打断静默」的测试。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
