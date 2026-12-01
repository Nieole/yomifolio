# 24: 收口：只剩一个取数原语

**What to build:** 取数生命周期只剩一个原语：会话版 `useLatestRequest` 删除；取数代码里不再有手写世代号，也不再有为刷新水位加的 `exhaustive-deps` 豁免。会话规格不再说「竞态与错误归消费者处理」，改为由原语持有。

这是取数原语的 contract。

**Blocked by:** 21, 22, 23

**Status:** ready-for-agent

- [ ] 会话目录下的 `useLatestRequest` 删除；`useRequestLifetime` 若已没有使用方，一并删除。
- [ ] 前端非测试代码里，取数用途的手写世代号、计数 ref、`let active`/`cancelled` 不再出现。图片缓存、离线阅读、SSE 连接自己的生命周期不在此列。
- [ ] 为刷新水位加的 `exhaustive-deps` 豁免不再出现。
- [ ] `web/src/session/SPEC.md`（mm-session）把「竞态与错误归消费者处理」改为当前事实：竞态与刷新订阅由取数原语持有，错误仍归消费者。核对入口补上原语的测试。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 归属补充：21–23 没点名的取数生命周期写法由本票迁：`SeriesReviewPanel`、`SeriesIdentificationPanel`、`useReaderSiblings`、`useReaderBookData`、`useReaderBookmarks`、`SettingsMetadataOperationsPage`、`useTaskBubbles`。页面图片缓存、离线阅读、SSE 连接自己的生命周期除外。
