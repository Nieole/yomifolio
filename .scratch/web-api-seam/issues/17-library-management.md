# 17: 资料库管理

**What to build:** 两种占用情况的提示：
- 删除一个正在使用的资料库时，管理员看到明确的「资料库正在使用，未删除」；
- 保存一个暂时被占用的资料库时，提示稍后重试，并能看到是哪些运行占着它。

两种答复都写在资料库家庭的拒绝表里。删除按 mm-adr-0013 答明确冲突，保存答可重试。资料库的 `id` 在前端也是数字。

上下文见本目录 `spec.md`「拒绝目录与错误文案」「读视图与字段约定」。

**Blocked by:** 04

**Status:** ready-for-agent

- [x] 资料库的列表、创建（201）、更新、删除，以及 `/libraries/{libraryId}` 下的其余 JSON 路由经 adapter 登记，移出未迁移名单。
- [x] 拒绝表至少包含：
  - 删除遇占用：409 `library_busy`，详情带 `DeleteResult`（取消与提交的事实，含排空超时）；
  - 删除被取消：`library_delete_cancelled`；
  - 保存遇占用：503 `library_unavailable`，带 `Retry-After`，详情带冲突列表；
  - `relocation_required`、`relocation_protected`；
  - 校验失败：422，详情带字段问题；
  - 未找到。

  每行带中英文案键。
- [x] `library_unavailable` 这一行全包共享，任务启动（18）、迁移（19）复用同一行；结构测试保证它的状态码与文案键一致。
- [x] 删除响应里的 `status` 判别字段退役：成功用视图，失败用 `code`。
- [x] 资料库视图的 `id` 为数字。前端各处 `String(lib.id)` / `Number(library?.id)` 补救删除；编排、提案审核、AI 分组页里手写的资料库选项类型改用生成类型。
- [x] 前端资料库删除弹窗、表单弹窗、资料库管理的错误分支按生成的拒绝码与详情类型读取，渲染测试覆盖每种拒绝的提示。
- [x] 后端测试穿过 `Host.SetupRoutes`，覆盖每种拒绝。
- [x] CHANGELOG 给写 `/api` 脚本的人记一条：资料库删除结果改用 `code` 判别。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：经 adapter 登记的路由，成功状态码创建类统一 201、入队类统一 202，其余 200；与现状不同的，在 CHANGELOG 给写 `/api` 脚本的人那一条里列出。
- 2026-12-01 归属补充：`POST /api/libraries/{libraryId}/scan`、`/cleanup` 归本票。共享拒绝行 `library_unavailable`、任务启动错误、`relocation_protected` 由 04 放进共享表，本票复用。
