# 16: KOReader 管理与 MCP 管理

**What to build:** 设置页里的 KOReader 账号与同步设置、MCP 的操作记录、凭据与清理，经 adapter 下发视图，前端换成生成类型。KOReader 设置复用 15 的 `ETag` 支持，防止并发保存相互覆盖。KOReader 设备端点不在本票范围。

上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「拒绝目录与错误文案」。

**Blocked by:** 15

**Status:** ready-for-agent

- [x] KOReader 管理路由（账号、设置、相关任务）与 MCP 管理路由（操作、凭据、清理）经 adapter 登记，移出未迁移名单。创建类路由声明 201，入队类路由声明 202。
- [x] KOReader 设置的读写改用 adapter 的 `ETag`/`If-Match`。
- [x] 凭据等按功能写的错误翻译改为拒绝表，带中英文案键。
- [x] KOReader 设备端点（`/koreader/*`）与 MCP 协议端点保持原样，有测试证明。
- [x] 前端 KOReader 设置、MCP 设置页消费处改用生成类型，`features/koreader-settings` 里手写的类型删除。
- [x] 后端测试穿过 `Host.SetupRoutes`；前端渲染测试照旧通过。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`POST /api/system/koreader/apply-matching`、`/rebuild-hashes`、`/reconcile` 归本票。签发 MCP 凭据 `POST /api/mcp/credentials` 按状态码规则由 200 改为 201。
