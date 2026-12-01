# 24: 收口：只剩一个取数原语

**What to build:** 取数生命周期只剩一个原语：会话版 `useLatestRequest` 删除；取数代码里不再有手写世代号，也不再有为刷新水位加的 `exhaustive-deps` 豁免。会话规格不再说「竞态与错误归消费者处理」，改为由原语持有。

这是取数原语的 contract。

**Blocked by:** 21, 22, 23

**Status:** ready-for-agent

- [x] 会话目录下的 `useLatestRequest` 删除；`useRequestLifetime` 若已没有使用方，一并删除。
- [x] 前端非测试代码里，取数用途的手写世代号、计数 ref、`let active`/`cancelled` 不再出现。图片缓存、离线阅读、SSE 连接自己的生命周期不在此列。
- [x] 为刷新水位加的 `exhaustive-deps` 豁免不再出现。
- [x] `web/src/session/SPEC.md`（mm-session）把「竞态与错误归消费者处理」改为当前事实：竞态与刷新订阅由取数原语持有，错误仍归消费者。核对入口补上原语的测试。
- [x] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 归属补充：21–23 没点名的取数生命周期写法由本票迁：`SeriesReviewPanel`、`SeriesIdentificationPanel`、`useReaderSiblings`、`useReaderBookData`、`useReaderBookmarks`、`SettingsMetadataOperationsPage`、`useTaskBubbles`。页面图片缓存、离线阅读、SSE 连接自己的生命周期除外。
- 2026-12-01 范围补充（22 交接）：原语有一处缺口，组件卸载后再调 `run`/`follow`，拿到的是作废之后的新世代号，请求仍被当成有效。这违反了「本次挂载」的有效期，由本票修复并补测试。
- 2026-12-01 范围补充：按 AGENTS.md「用户可见改动写 CHANGELOG」，本票写一条，汇总 03、21–23 用户看得见的效果：快速切换不再串数据；换账号后迟到的响应不弹 toast、不写离线数据；被新输入打断的搜索静默放弃，真正超时才提示。
- 2026-12-01 用户决定：`ToastProvider` 用 3.2 秒的 `window.setTimeout` 移除提示，卸载时不清定时器，测试环境拆掉后才触发，会在 vitest 里偶发 unhandled error `window is not defined`（曾出现在 `libraryActions.test.tsx`）。由本票修：卸载时清掉定时器，并补测试。
- 2026-12-01 用户决定：修 `useLibraryManagement.afterSave` 的竞态。现状是先 `invalidate()` 再 `await fetchLibraries()`，刷新订阅随即发出新请求，把 afterSave 自己那次取代掉，所以 `librarySave.refreshFailed` 在真实会话里永远弹不出来。修完补一条不 mock 刷新订阅的测试。
- 2026-12-01 用户决定：几处完全没有生命周期守卫的读请求也接到原语上：`useDirectoryBrowser`（资料库与迁移弹窗共用）、`useLibraryManagement` 的能力读取、`useExternalLibrary.recover` 里的 `fetchTransferRuns`、`useLibraryFilterOptions.loadFilterOptions`。
- 2026-12-01 交接：23 留下了 `SettingsMetadataOperationsPage` 与 `useTaskBubbles` 迁移的现成补丁，路径是 /tmp/claude-1000/-home-alex-workboox-yomifolio/f75613c5-a0f5-45da-9629-588522f80fbb/scratchpad/t23-for-24-metadataops-taskbubbles.patch。会话版 `useLatestRequest` 与 `useRequestLifetime` 已没有使用方。
- 2026-12-01 用户决定：上述剩余无守卫读请求也由本票接到原语上：`SettingsTagsPage`、`SettingsUsersPage`、`DuplicatesPanel`、`SettingsConnectionsPage`（尽量删掉它们的 `exhaustive-deps` 豁免），以及 `ReviewCenter`、`SeriesCustomFieldsEditor`、`AddToCollectionModal`、`BulkEditSeriesModal`、`useSeriesEdit` 读标签和作者那一段。
