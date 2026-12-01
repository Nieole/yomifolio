# 08: 书信息、相邻书与页清单视图

**What to build:** 打开一本 0 页的书时页面不会崩，而是显示「没有页」。之前下载到离线的书升级后照样能打开。浏览器读到书的其余路由统一用 07 定义的书视图；页清单删掉指向不存在路由的 `url`；没有调用方的 `/api/books/{seriesId}` 删除。

上下文见本目录 `spec.md`「读视图与字段约定」。

**Blocked by:** 07

**Status:** ready-for-agent

- [x] `book-info`、`book-next`、`book-prev` 经 adapter 登记，返回书视图，移出未迁移名单。
- [x] 页清单经 adapter 登记，项里只有页号；0 页时返回 `[]`。前端 `Page` 类型删掉 `width`/`height`。
- [x] 删除 `GET /api/books/{seriesId}`；断言旧 `url` 路径的 Go 测试相应改写。
- [x] 离线兼容：书视图保留的字段一律不改名，阅读器不依赖 `has_cover`。加一条前端测试：用旧形状的离线缓存 book-info 能打开阅读。
- [x] 前端测试：0 页的书显示「没有页」，不抛错。
- [x] 阅读器取书信息的地方改用生成类型，`pages/book-reader` 里手写的书类型删除。
- [x] 后端测试穿过 `Host.SetupRoutes`。
- [x] CHANGELOG 记一条：0 页的书不再出错。另给写 `/api` 脚本的人记两条：书信息字段已裁剪；删除了 `/api/books/{seriesId}` 与页清单的 `url`。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
