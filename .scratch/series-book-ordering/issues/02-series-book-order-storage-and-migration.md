# 02: 系列书序持久化模型、扫描保护与历史库迁移回填

**What to build:** 按 `mm-adr-0022` 建立**系列书序**的持久化数据模型与物化刷新机制：每个**系列**可持久化其排序策略，单本**书**的语义编号、管理员手工顺序与物化规范位次三列职责分离；扫描入库、增量/强制重扫与**资料库路径迁移**永不覆写人工顺序，且自动维护规范位次与系列统计；历史资料库在服务升级启动时通过一次性幂等迁移自动回填，无需全库强制重扫。

**Blocked by:** 01: 升级智能书序引擎与回归修复

**Status:** ready-for-agent

- [ ] `series` 表新增 `book_sort_mode`（默认 `auto`，限定 `auto` / `natural` / `modified_at` / `manual`）；`books` 表新增可空 `manual_order` 与非空 `canonical_order`，并重新生成 `sqlc` 绑定
- [ ] 扫描器保持文件名/标题驱动（不自动采信 `ComicInfo.xml` 的 `<Number>`），无法解析编号时将 `books.sort_number` 写入 `NULL` 而非 `0`
- [ ] 扫描冲突更新路径（含增量重扫与强制重扫）只更新解析出的 `sort_number` 与文件信息，绝不覆盖已有 `books.manual_order`
- [ ] 提供统一的系列规范位次重算与落库入口：按系列 `book_sort_mode` 调用统一排序引擎批量写入 `books.canonical_order` 并刷新 `series_stats`；扫描导致系列内书增删或文件名/修改时间变化时自动触发该刷新
- [ ] `SeriesBooks` 读路径读取并遵循 `series.book_sort_mode` 与 `manual_order`，使系列详情、阅读器上下本、继续阅读、OPDS 与 Mihon 均按持久化的**系列书序**工作
- [ ] 通过递增 `PRAGMA user_version` 实现崩溃安全、可幂等重跑的启动迁移：添加新列与新索引，并以新版 `booksort` 一次性回填历史 `books.sort_number`、`books.canonical_order` 及 `series_stats`
- [ ] 在数据库迁移测试中验证旧版含错序 `sort_number` 库的升级与二次幂等运行；在扫描器测试中验证增量/强制重扫不丢 `manual_order`、且 `manual` 模式下新扫描入库的书在同分卷末尾按 `auto` 追加入序并刷新 `canonical_order`
