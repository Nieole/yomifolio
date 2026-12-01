# 09: 目录读取：系列列表、搜索、详情、继续阅读与系列字段

**What to build:** 书架、全局搜索、系列信息、继续阅读这些目录读取经 adapter 下发视图，前端换成生成类型。展示组件里不再出现 `{String, Valid}`。中文界面下这些页面的错误提示是中文。

上下文见本目录 `spec.md`「读视图与字段约定」「拒绝目录与错误文案」。

**Blocked by:** 07

**Status:** ready-for-agent

- [ ] 阅读家庭的以下读取路由经 adapter 登记，移出未迁移名单：
  - 按资料库的系列分页；
  - 全局搜索；
  - 系列信息；
  - 继续阅读（返回书视图）；
  - 最近与全部；
  - 系列的标签、作者、链接、自定义字段读取；
  - 系列评价（读、写、删）。
- [ ] 系列分页项改为独立的视图，不再直接是 sqlc 查询行，SQL 列别名不再成为契约。
- [ ] 搜索游标失效改为一条拒绝行（`invalid_search_cursor`），前端按生成的拒绝码分支。
- [ ] 这些路由手写的英文错误文案改为拒绝行加中英文案键。
- [ ] 前端书架、搜索、资料库卡片、系列搜索弹窗等消费处改用生成类型；对应的手写类型删除；读 `.Valid` 的地方改读 `T | null`；为 `null` 数组加的 `Array.isArray` 防御删除。
- [ ] 新增或改写的前端夹具使用按生成类型定型的共享构造器。
- [ ] 后端测试穿过 `Host.SetupRoutes`，覆盖每条迁移路由的成功形状与至少一条拒绝；前端渲染测试照旧通过。
- [ ] CHANGELOG 给写 `/api` 脚本的人记一条：系列列表与详情的空值改为 `null`，错误带 `code`。
- [ ] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 用户决定：书架刮削（`useSeriesScraping.fetchSeriesDetail`）原本误调 `GET /api/series/{libraryId}`，导致从书架刮削时锁定字段不生效。改为读真正的系列详情；`GET /api/series/{libraryId}` 随后没有调用方，比照 `/api/books/{seriesId}` 删除，CHANGELOG 记一笔。
- 2026-12-01 归属补充：本票还迁 `GET /api/series/recent-read`、`GET /api/series/{seriesId}/continue`、`GET /api/tags/all`、`GET /api/authors/all`、`GET /api/tags/search`、`GET /api/authors/search`。`continue` 现回 `reading.Continue`（ID 与计数），照现有语义迁成视图，不改成返回书。
