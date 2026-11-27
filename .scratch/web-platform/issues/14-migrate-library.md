# 14: 迁移：资料库

**What to build:** 资料库相关的请求改为直接用 fetch，行为不变：

- 资料库页：系列列表与搜索、筛选选项、多选、卡片操作、刮削、智能书架；
- 资料库管理：增删改、删除资料库对话框、目录浏览；
- 外部库、批量编辑系列、加入合集、重复项面板、刮削源列表。

同时发起的相同系列搜索仍然只发一次请求，结果共享。

**Blocked by:** 11（fetch 迁移准备）

**Status:** ready-for-agent

- [ ] 本区域所有请求改为直接调用 `fetch`，遵守 spec 的写法规则：
  - 每个请求都带 `AbortSignal.timeout(REQUEST_TIMEOUT_MS)`；
  - 改写类请求展开 `csrfHeaders()`；
  - JSON 请求体设 `Content-Type: application/json`；
  - 只在用到响应体的地方调用 `res.json()`；
  - 响应不是 2xx 时经 `throwIfNotOk` 抛错；
  - 查询串用 `query()` 生成。
- [ ] 按 409、422、`code` 判断的错误分支改为判断 `HttpError` 的 `status` 和 `body.code`。从错误响应体里读出的部分结果（例如部分提交的 ID、失败明细）改从 `body` 读。这些分支的界面表现不变。
- [ ] 「拿不到响应」的判断改为「错误不是 `HttpError`」。
- [ ] 本区域不再引用共享 axios 实例和 `isAxiosError`。
- [ ] 本区域原来 mock 共享 axios 实例的测试改用 `fetchStub`，断言 URL、查询串、请求方法、请求体，以及各错误分支的界面表现。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
- [ ] 系列搜索的请求去重改为共享解析后的数据 Promise，不共享 `Response`：`Response` 的 body 只能读一次。测试断言：两个同时发起的相同搜索只触发一次 `fetch`，并且拿到同一份数据。
- [ ] 删除资料库失败时，从错误响应体里读出的失败明细照旧显示；需要迁移资料库路径和路径受保护这两个分支照旧。测试覆盖。
