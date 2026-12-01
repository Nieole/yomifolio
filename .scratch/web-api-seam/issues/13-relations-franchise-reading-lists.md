# 13: 关系、作品群与阅读清单

**What to build:** 系列关系、作品群图与阅读清单经 adapter 下发视图，前端换成生成类型。操作失败时显示本地化说明。作品群图里的关系形状只剩一份。

上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「拒绝目录与错误文案」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 系列关系（读、建、删）、系列作品群、资料库作品群图、作品群状态、阅读清单（增删改查、条目）经 adapter 登记，移出未迁移名单。
- [x] 两个作品群图处理器里逐字复制的局部关系结构合成一个视图，前端第三份手写定义删除。
- [x] 关系、阅读清单两处按功能写的错误翻译改为拒绝表，带中英文案键，不再把 `err.Error()` 发给用户。
- [x] 前端作品群图、系列关系、阅读清单消费处改用生成类型；新夹具用共享构造器。
- [x] 后端测试穿过 `Host.SetupRoutes`；前端渲染测试照旧通过。
- [ ] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`PUT /api/relations/{relationId}`、`GET /api/libraries/{libraryId}/franchise` 归本票。
