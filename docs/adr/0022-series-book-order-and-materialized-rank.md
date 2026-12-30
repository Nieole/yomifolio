---
id: mm-adr-0022
type: architecture-design
title: 系列书序分层与规范位次物化
status: draft
parent: mm-architecture
references: [mm-domain-language, mm-adr-0010, mm-adr-0019]
---

# 系列书序分层与规范位次物化

系列内的排序拆分为服务端持久化的**系列书序**（仅管理员可改，驱动默认展示、阅读器翻页、继续阅读、OPDS/Mihon、阅读列表下一本与默认封面挑选）与浏览器本地的**浏览排序**（所有登录读者可用，仅改变当前页面呈现，绝不改变阅读导航）。存储层将**书**的语义编号、人工顺序与物化规范位次三列分离：`series.book_sort_mode` 记录排序策略（`auto` / `natural` / `modified_at` / `manual`），`books.sort_number` 只保留解析出的语义话号/卷号（无编号为空），`books.manual_order` 只保存管理员自定义顺序且扫描永不覆写，`books.canonical_order` 由统一排序引擎物化整个系列的规范位次（含分卷外层边界与卷内顺序），供 SQL 封面索引与有序查询直接消费，消除 Go 与 SQL 排序口径分叉。

## Considered Options

- **复用 `books.sort_number` 承载所有排序策略的排位**：可少建字段，但 `books.sort_number` 同时用于 Mihon 话号输出与 `ComicInfo.xml` `<Number>` 导出，写入修改时间或人工排位会污染外部协议语义，也无法兼顾分卷外层顺序。
- **不物化 `canonical_order`，全部由 Go 在内存重排**：省去写时维护，但封面挑选、`series_stats` 刷新与外部传输等 SQL 查询无法继续利用部分索引（`idx_books_cover_pick`），且极易再度出现 SQL 与 Go 排序不一致。
- **不区分系列书序与浏览排序，所有切换都持久化到系列**：少一层概念，但读者为追更切换倒序会把全站阅读器的「下一本」弄反，且普通读者无法独立调整浏览顺序。

## Consequences

- 凡会改变系列内书集合或排序配置的路径（扫描增删书、切换 `series.book_sort_mode`、保存或重置 `books.manual_order`、升级迁移回填），均须经统一排序引擎刷新该系列的 `books.canonical_order` 及 `series_stats`。
- 扫描落库（`UpsertBookByPath` / `UpsertBookByPathKeepingPagesAndCover`）只刷新解析出的 `books.sort_number`，不得覆盖 `books.manual_order`；自定义书序下新扫描入库的书（`manual_order` 为空）在同一分卷内追加至末尾并按 `auto` 排列。
- **浏览排序**（含按文件修改时间或名称浏览及正/倒序翻转）只在前端内存与浏览器本地存储内生效；`BookView` 仅按最小视图原则补齐 `file_modified_at`（遵循 `mm-adr-0019`），阅读器相邻书与继续阅读继续完全以服务端**系列书序**为准。
