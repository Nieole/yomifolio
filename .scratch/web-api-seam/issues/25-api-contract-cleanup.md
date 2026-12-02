# 25: 收口：未迁移名单清空，前端不再有手写的后端镜像

**What to build:** 浏览器用的 `/api` JSON 路由全部经 adapter 登记，未迁移名单为空。前端不再有任何手写的后端响应镜像，改错字段名、引用不存在的错误码都会在 CI 里变红。写 `/api` 脚本的人能在 CHANGELOG 的一处查到这次的全部破坏性改动。

这是 adapter 的 contract。

**Blocked by:** 06, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20

**Status:** ready-for-agent

- [x] 未迁移名单为空。结构测试保留，断言每条 `/api` JSON 路由都经 adapter 登记，并且不再接受名单。
- [x] `/api` JSON 路由里不再有手写英文字面量的错误写出；旧的错误写出函数若已没有调用方，删除。
- [x] 前端 `sql.Null*` 镜像文件删除。各 `types.ts` 只剩前端自有的类型（草稿、界面状态），不再声明后端响应形状。
- [x] tsgen 的手工清单只剩不经路由的契约：运行推送载荷、事件名、刷新区域、拒绝码与拒绝详情。
- [x] `internal/api/SPEC.md`（mm-api）与 `web/SPEC.md`（mm-web）按当前事实更新契约描述与核对入口。
- [x] CHANGELOG 汇总给写 `/api` 脚本的人的破坏性改动：空值改为 `null`；书视图字段裁剪；删除的路由与字段；错误统一带 `code`；意外错误不带 `error`；进度、刮削应用、资料库删除的结果改为枚举或 `code`；刷新帧格式。
- [x] mm-adr-0019、mm-adr-0020 的状态不在本票改动，由用户审阅后决定。
- [x] 门禁通过：`scripts/check.sh --full`。
- 2026-12-01 主会话定（15 交接）：`authGate` 自己回的 401/403（`login_required`、`csrf_invalid`、`admin_required`、`password_change_required`）目前只有 `error`，由本票补上稳定的 `code`。依据是用户故事 30；只在答复体里加字段，鉴权模型与状态码不变，前端「会话过期」判断不受影响。

## Comments

- 2026-12-01 用户决定（13 遗留）：`PUT /api/relations/{id}` 改不存在的关联时回 404 `relation_not_found`（SQL 要检查影响行数），写进 CHANGELOG。
- 2026-12-01 用户决定（13 遗留）：作品群图页 `franchise-graph/index.tsx` 的取数接到原语上，失败时显示本地化提示。
- 2026-12-01 用户决定（19 遗留）：前端 `useExternalLibrary.clearExternalSession` 调的 `DELETE …/external-libraries/session/{sessionId}` 在后端不存在，删掉这次调用。
- 2026-12-01 用户决定：给了但不合法的查询参数一律回 400 `invalid_query`。本票清扫已合入的各家庭，凡是还在静默回落默认值的都改过来，写进 CHANGELOG。又建又改的路由一律回 201，同样核对一遍。
- 2026-12-01 清理（09、18、19 交接）：`web/src/api/contracts.ts` 已没有导入方，`cmd/tsgen` 的 `nullTypeNames` 随之可删；`ListSeriesByLibrary` 这条 SQL 已没有生产调用方；`writeTaskLaunchError` 若已没有调用方就删除。
- 2026-12-01 用户决定：查询参数给了但超出上下限，也回 400 `invalid_query`，不再夹到上限。本票清扫，包括 12 的智能书架 `limit`/`preview_limit`；参数解析辅助函数（`parseQueryInt`、`parseQueryIntIn`、`optionalPositiveQueryInt`、`requiredQueryInt64`、`parseQueryBool`）能合并的合并，`internal/api/SPEC.md` 如实列出。
- 2026-12-01 主会话定（比照用户此前几次「纳入」的选择）：书架刮削失败（`useSeriesScraping` 的 `onError`）改为和系列页一样，显示服务端给的本地化原因。
