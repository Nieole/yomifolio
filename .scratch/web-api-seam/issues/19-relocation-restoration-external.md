# 19: 迁移、恢复与外部库

**What to build:** 资料库路径迁移、恢复与外部库传输返回的每一种拒绝，都有对应的本地化说明，不再落到通用的「操作失败」。前端不再自己按 code 拼文案键。

上下文见本目录 `spec.md`「拒绝目录与错误文案」。

**Blocked by:** 17

**Status:** ready-for-agent

- [ ] 迁移计划、迁移操作、恢复与外部库会话的 JSON 路由经 adapter 登记，移出未迁移名单；入队类路由声明 202。
- [ ] 迁移的错误翻译改为拒绝表，恢复会返回的每个码（如 `relocation_conflict`、`relocation_check_queued`）都有中英文案；`library_unavailable` 复用全包共享的那一行。
- [ ] 外部库的 `external_root_overlap`、`external_root_unresolvable` 改为拒绝行；前端外部库功能按生成的拒绝码分支。
- [ ] 前端退役拼 code 的文案键（迁移提交错误、恢复错误两组），改为显示后端的 `error`；后端从不发的 `facts_changed` 文案与其测试删除。
- [ ] `LibraryRelocationProtection` 由数据库类型的别名改为独立视图。
- [ ] 前端迁移弹窗、恢复弹窗与外部库消费处改用生成类型。
- [ ] 后端测试穿过 `Host.SetupRoutes`，覆盖每种拒绝；前端渲染测试覆盖改为后端文案后的提示。
- [ ] CHANGELOG 记一条：迁移与恢复的每种失败都有本地化说明。
- [ ] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 用户决定：`external_root_overlap`、`external_root_unresolvable` 统一回 409（建外部库会话那条原来回 400），CHANGELOG 记一笔。
- 2026-12-01 归属补充：`/api/libraries/{libraryId}/` 下迁移相关的 6 条（`relocation-plans`、`relocation-plans/latest`、`relocation-source-roots`、`relocation-restoration`、`relocation-restoration/checks`、`relocation-restoration/release`），以及 `external-libraries/session…` 4 条归本票。
