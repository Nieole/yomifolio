# 12: 合集、合集视图与智能书架

**What to build:** 合集、合集视图与智能书架经 adapter 下发视图，前端换成生成类型。操作失败时，用户看到的是当前界面语言的说明，不再是后端的内部错误原文。

上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「拒绝目录与错误文案」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 合集（增删改查、成员）、合集视图（含智能视图）、智能书架的过滤条件与快照路由经 adapter 登记，移出未迁移名单。创建类路由声明 201。
- [x] 合集、智能书架、过滤条件三处按功能写的错误翻译改为拒绝表；不再把 `err.Error()` 发给用户；每行带中英文案键。
- [x] 前端合集页、智能书架消费处改用生成类型，`pages/collections` 里手写的类型删除；新夹具用共享构造器。
- [x] 后端测试穿过 `Host.SetupRoutes`，覆盖成功形状与每种拒绝；前端渲染测试照旧通过。
- [x] CHANGELOG 记一条：合集与智能书架的错误提示随界面语言。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`GET`、`POST /api/libraries/{libraryId}/smart-filters` 归本票。
- 2026-12-01 用户决定：又建又改（upsert）的路由一律算创建，回 201。
- 2026-12-01 用户决定：给了但不合法的查询参数一律回 400 `invalid_query`，没给的照旧用默认值。
- 2026-12-01：stress 唯一的红是整机过载（load≈50）下 ApplicationRoutes 超时，单独重跑 5 轮全绿，按用户决定接受。
