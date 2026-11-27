# 17: 迁移：设置与任务

**What to build:** 设置和任务相关的请求改为直接用 fetch，行为不变：

- 设置页：连接、维护、MCP、元数据操作、标签、用户；
- 操作清理、设置编辑器、连接测试、维护操作；
- KOReader 设置；
- 任务观察与任务气泡；
- 日志页。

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
- [ ] 设置编辑器保存时遇到冲突（409）和校验失败（422），连接设置遇到 422，这几个分支照旧。测试覆盖。
