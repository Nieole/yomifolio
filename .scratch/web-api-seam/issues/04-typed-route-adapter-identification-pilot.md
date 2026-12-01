# 04: 类型化路由 adapter 与拒绝目录，系列识别家庭试点

**What to build:** 给浏览器加一条 JSON 路由时，维护者只需登记一次，就同时得到三样东西：前端生成类型、错误翻译、契约测试覆盖。本票落地 adapter、拒绝目录、tsgen 改读路由表，并把系列识别家庭的 13 条路由迁过来作为试点。这个家庭已经有 `identificationRefusals` 这张表。

用户能看到的变化：识别相关的错误提示随界面语言显示；参数不合法、请求格式不对时，提示统一。

这是 adapter 的 expand：其余家庭照旧用 `jsonResponse` 工作，由 07–20 分批迁入，25 收口。上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「拒绝目录与错误文案」「tsgen」，以及 mm-adr-0019。

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] adapter 注册时声明四样东西：响应视图类型、可选的 JSON 输入类型、成功状态码（200/201/202，每次调用不变）、所属拒绝表。handler 的形状是「请求 → 视图或错误」。
- [ ] adapter 统一处理：
  - 解码 JSON 请求体，格式坏了回 400 拒绝 `invalid_body`；
  - 经现有的唯一响应出口编码，非管理员的宿主路径脱敏照常生效，有测试证明经 adapter 的路由同样被脱敏；
  - 视图里的切片永远不编码成 `null`，有测试证明。
- [ ] 拒绝行的形状：领域错误 → 状态码、`code`、文案键，可选 `Retry-After`，可选有类型的详情。另有一张共享表，至少含 `invalid_id`、`invalid_body`、`internal`。
- [ ] 没有命名的意外错误回 `{code: "internal"}`，不带 `error`，并用带 ctx 的 slog 记录。经 adapter 的路由不再把 `err.Error()` 发给用户。
- [ ] 文案键按请求的界面语言取后端消息表里的文案。
- [ ] 参数解析辅助函数出错时返回拒绝；`parseID` 拒绝 ≤0 的值，回 `invalid_id`。
- [ ] 结构测试遍历路由注册表，断言三件事：
  - 每条 `/api` JSON 路由要么经 adapter 登记，要么在「未迁移」名单里。名单初始为本票之外的全部 `/api` JSON 路由，只许减不许增；
  - 同一个 `code` 全包只对应一种状态码和一个文案键；
  - 每个文案键都有中英两版。
- [ ] tsgen 的目标改为两部分：
  - 路由表上登记的视图与输入类型；
  - 一份很短的手工清单，放运行推送载荷等不经路由的契约。

  拒绝码以字面量联合导出，按 code 的详情类型一并导出；前端 `errorCode` 返回这个联合。
- [ ] 系列识别家庭的 13 条路由全部迁完：`identificationRefusals` 改成通用的拒绝行并带上文案键；前端识别相关的调用处改用生成的拒绝码，`PendingSeriesCard` 的 `CONFLICT_CODES` 删除。
- [ ] 识别家庭的后端测试穿过 `Host.SetupRoutes`；原来直接调 handler 的识别测试改写或删除。
- [ ] Mihon、OPDS、KOReader 设备端点、MCP、SSE 与二进制路由不受影响。
- [ ] `internal/api/SPEC.md`（mm-api）补上 adapter、拒绝目录与视图约定的当前契约。
- [ ] CHANGELOG 记一条：识别相关的错误提示随界面语言显示。另给写 `/api` 脚本的人记一条：识别接口的错误一律带 `code`，意外错误不再带 `error`。
- [ ] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`；前端测试有改动，加 `--stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
