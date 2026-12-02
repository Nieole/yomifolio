# 11: 统计、推荐、书签与阅读时长

**What to build:** 仪表盘、统计、推荐、书签和阅读时长经 adapter 下发视图，前端换成生成类型；中文界面下这些页面的错误提示是中文。

上下文见本目录 `spec.md`「读视图与字段约定」「拒绝目录与错误文案」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 统计（仪表盘、时段、连续天数、热力图、阅读时长、最近阅读）、推荐、书签（读、加、删）、单书阅读时长与 `/reading-time` beacon 经 adapter 登记，移出未迁移名单。
- [x] beacon 的 CSRF 豁免保持不变，有测试证明。
- [x] 这些路由的错误改为拒绝行加中英文案键。
- [x] 前端仪表盘、洞察、书签等消费处改用生成类型，对应的手写类型删除。
- [x] 后端测试穿过 `Host.SetupRoutes`；前端渲染测试照旧通过。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`GET /api/stats/recent-read` 归本票。
- 2026-12-01 用户决定：又建又改（upsert）的路由一律算创建，回 201。
- 2026-12-01 用户决定：给了但不合法的查询参数一律回 400 `invalid_query`，没给的照旧用默认值。
