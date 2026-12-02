# 14: 提案审核、AI 分组审核、审核收件箱与批量编辑

**What to build:** 提案审核、AI 分组审核、审核收件箱与系列批量编辑经 adapter 下发视图，前端换成生成类型。裁决失败时显示本地化说明。AI 分组审核仍由后端返回权威裁决结果（mm-adr-0014）。

上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「拒绝目录与错误文案」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 提案审核（列表、详情、裁决）、系列元数据审核、AI 分组审核、审核收件箱、批量编辑、手动作品群重建经 adapter 登记，移出未迁移名单。
- [x] AI 分组等按功能写的错误翻译改为拒绝表，带中英文案键，不再把 `err.Error()` 发给用户。
- [x] 前端审核中心、提案审核、AI 分组审核消费处改用生成类型；新夹具用共享构造器。
- [x] 后端测试穿过 `Host.SetupRoutes`；前端渲染测试（含现有的审核消费者测试）照旧通过。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`POST /api/series/bulk-update`（书架收藏批量）、`POST /api/libraries/{libraryId}/ai-grouping`、`POST /api/system/rebuild-franchises` 归本票。
- 2026-12-01 用户决定：又建又改（upsert）的路由一律算创建，回 201。
- 2026-12-01 用户决定：给了但不合法的查询参数一律回 400 `invalid_query`，没给的照旧用默认值。
