# 10: 阅读进度与已读标记

**What to build:** 标记已读失败、但其中一部分已经提交时，界面如实反映哪些书已标记成功。进度写入的结果用枚举表达，不再是英文句子。Mihon 协议里同名的字段保持原样。

上下文见本目录 `spec.md`「读视图与字段约定」「拒绝目录与错误文案」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 单本进度写入、批量进度、批量同步、已读标记经 adapter 登记，移出未迁移名单。
- [x] 进度写入的成功结果改为视图里的枚举字段，取代 `"Progress updated"` / `"Progress unchanged"`。
- [x] Mihon 的进度响应保持原样：两者在实现上分开，有测试证明 Mihon 侧不变。
- [x] 已读标记部分提交改为一条有名字的拒绝，详情带 `committed_book_ids`，状态码沿用现状。前端已读状态改写处按生成的详情类型读取。
- [x] 这些路由的其余错误改为拒绝行加中英文案键。
- [x] 离线进度补传照旧工作（离线阅读的现有测试通过）。
- [x] 后端测试穿过 `Host.SetupRoutes`；前端以 `fetchStub` 测部分提交的界面表现。
- [x] CHANGELOG 给写 `/api` 脚本的人记一条：进度写入的结果改为枚举。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
