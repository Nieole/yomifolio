# 07: 系列上下文视图端到端

**What to build:** 系列页的书序与分卷和阅读器一致：从系列页点开一本、读完翻到下一本，不会跳顺序；阅读器顶栏的卷内列表与系列页的分卷相同。系列页不再自己排序和分卷，直接采用服务端结果。

`/api/series/{id}/context` 经 adapter 下发系列上下文视图，书用新的书视图，每卷带一份有序的 `book_ids`。前端新建一个系列上下文功能模块，系列页和阅读器共用。

上下文见本目录 `spec.md`「读视图与字段约定」「系列上下文与书序」。

**Blocked by:** 01, 03, 04

**Status:** ready-for-agent

- [x] 系列上下文路由经 adapter 登记，移出未迁移名单。
- [x] 视图是纯结构体，不引用 `database.*` 行或 `sql.Null*`，可空字段生成 `T | null`。系列本身的字段与标签、作者、链接也一并改成视图。
- [x] 定义书视图，字段只有：`id`、`series_id`、`name`、`title`、`volume`、`page_count`、`last_read_page`、`is_read`、`has_cover`。
- [x] 每个卷摘要带该卷的有序 `book_ids`。平铺的 `books` 保留，顺序为 `booksort` 的服务端顺序。不嵌入整本书；嵌入整本书的那条路径没有调用方，删除。
- [x] 前端系列上下文功能模块：
  - 取数接入 03 的原语，订阅「系列 ID + catalog」；
  - 消费生成的视图类型，直接采用服务端的书序与分卷。
- [x] 系列页：删除 `useSeriesVolumes` 的重新分卷与 `compareBooksForDisplay` 的重排；排序工具若没有其他调用方，连同它的测试一起删除。
- [x] 系列页组件里读 `.Valid` 的地方改读 `T | null`。
- [x] 阅读器的卷内列表改用卷的 `book_ids`，不再按 `volume` 原值过滤；阅读器里内联的精简上下文类型删除。
- [x] 按生成类型定型的共享夹具构造器，取代各测试里手写的系列上下文夹具。
- [x] 路由测试（穿过 `Host.SetupRoutes`）断言：「巻」系列的 `books` 顺序与 `book_ids`；首尾带空格的卷名并成一卷；书视图只有约定字段。原来拿响应与 sqlc 行比较的同义反复测试删除。
- [x] 前端渲染测试（`fetchStub`）断言：系列页的书序与分卷；阅读器卷内列表；切换系列的竞态测试照旧通过。
- [x] CHANGELOG 记一条：系列页书序与阅读器一致，并写明可见变化（「巻」、方括号年份、title 退位、卷名空格）。另给写 `/api` 脚本的人记一条：系列上下文的书字段已裁剪，空值改为 `null`。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
