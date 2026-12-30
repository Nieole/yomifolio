# 03: 全链路下游书序收口（系列封面、阅读列表与传输预取）

**What to build:** 消除 Go 端规范书序与 SQL 端原始排序字段之间的分叉，使**系列书序**真正成为全系统唯一事实源：所有系列自动封面挑选、阅读列表的下一本推荐、外部库传输与识别预取全部统一按物化规范位次工作，同时确保 Mihon 话号与 `ComicInfo.xml` `<Number>` 导出依然只输出纯净语义编号而不受修改时间或人工位次污染。

**Blocked by:** 02: 系列书序持久化模型、扫描保护与历史库迁移回填

**Status:** ready-for-agent

- [ ] 封面挑选部分索引 `idx_books_cover_pick` 与系列书序索引统一调整为基于 `(series_id, canonical_order, id)`，并重新生成 `sqlc` 绑定
- [ ] 所有 SQL 封面挑选与有序书查询——包括 `RefreshSeriesCover`、`RefreshSeriesStats`、迁移统计语句、各系列/合集/阅读列表/Mihon/待审/推荐的封面子查询、补充元数据与代理封面查询、`ListBooksBySeries`、外部传输书列表及识别证据预取——统一改为按 `canonical_order, id` 排序
- [ ] 修复阅读列表 `readingListTarget` 分叉，改用 `SeriesBooks` 返回的规范书序挑选第一本未读及全读完后的兜底书，不再直接比较原始 `sort_number` 与字典序 `name`
- [ ] 确认分页总序守卫测试全部通过，改动后的分页查询均保持唯一 `id` 决胜
- [ ] 通过 HTTP 与编排测试验证：当系列书序切换为 `natural`、`modified_at` 或 `manual` 时，系列默认封面与阅读列表 `next_book_id` 同步切向新的首书/下一本未读，而 Mihon 话号与 `ComicInfo.xml` 导出仍只反映纯净 `sort_number`
