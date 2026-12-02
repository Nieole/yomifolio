# 20: 系列编辑、刮削、ComicInfo、标签管理、来源与查重

**What to build:** 系列编辑、刮削与写回、标签管理、元数据来源与重复书面板的 JSON 路由经 adapter 下发视图，前端换成生成类型。刮削应用的结果用一个枚举表达，系列页与书架的两处前端解读合成一份。

上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「读视图与字段约定」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 系列刮削（刮削、搜索、应用）、重扫、打开目录、自定义字段写入、标签/作者等写入、ComicInfo 写回（202）、标签管理（改名、删除、合并）、元数据来源与搜索、重复书经 adapter 登记，移出未迁移名单。ComicInfo 导出等二进制路由不变。
- [x] 刮削应用的结果改为视图里的枚举字段；前端两处解读（类型名不同）改为同一个生成类型。
- [x] 重复书面板走自己的视图，照旧带哈希、路径与大小；非管理员的路径脱敏照常，有测试证明。
- [x] 这些路由的错误改为拒绝行加中英文案键。
- [x] 前端系列编辑、批量编辑、刮削、标签管理消费处改用生成类型，`features/series-metadata` 里手写的类型删除。
- [x] 后端测试穿过 `Host.SetupRoutes`；前端渲染测试照旧通过。
- [x] CHANGELOG 给写 `/api` 脚本的人记一条：刮削应用的结果改为枚举。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`POST /api/books/{bookId}/cover`、`POST /api/books/{bookId}/cover/upload`（multipart，只登记响应视图）、`POST /api/books/remove`、`POST /api/series/{seriesId}/rescan` 归本票。
- 2026-12-01 用户决定：又建又改（upsert）的路由一律算创建，回 201。
- 2026-12-01 用户决定：给了但不合法的查询参数一律回 400 `invalid_query`，没给的照旧用默认值。
