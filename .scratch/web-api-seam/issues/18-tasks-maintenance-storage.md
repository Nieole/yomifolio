# 18: 任务、运行、维护重建、页缓存与存储 IO

**What to build:** 任务中心、维护页、页缓存与存储 IO 的 JSON 路由经 adapter 下发视图。存储故障在所有路由上统一成一条共享拒绝，用 `code` 判别，不再用 `reason`。运行推送与任务中心的展示照旧。

上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「拒绝目录与错误文案」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 任务与运行（列表、详情、事件、采样、重试、暂停、恢复、取消）、维护重建（缩略图、首字母、索引、文件身份、清理缩略图）、页缓存、存储 IO 经 adapter 登记，移出未迁移名单。入队类路由声明 202。
- [x] 任务启动的错误翻译改为拒绝表；`library_unavailable` 复用全包共享的那一行，与 17、19 同一行。
- [x] 存储故障改为全包共享的一条拒绝：
  - 用 `code` 取代 `reason`，带 `Retry-After`；
  - 共用的写出处一次改完，所有会回存储故障的路由同时生效；
  - 前端的存储故障识别跟着改，离线访问判断照旧。
- [x] 前端任务中心、维护页消费处改用生成类型（多数已是生成类型），`features/task-observation` 里剩下的手写类型删除。
- [x] 后端测试穿过 `Host.SetupRoutes`；任务中心与存储故障的前端测试照旧通过。
- [x] CHANGELOG 给写 `/api` 脚本的人记一条：存储故障改用 `code` 判别。
- [ ] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`DELETE /api/system/tasks`、`/tasks/live`、`/tasks/summary`、`/tasks/pause-all`、`/tasks/resume-all`、`/tasks/{taskID}/disable`、`/tasks/{taskID}/enable` 归本票。
