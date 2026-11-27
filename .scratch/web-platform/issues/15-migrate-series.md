# 15: 迁移：系列

**What to build:** 系列相关的请求改为直接用 fetch，行为不变：

- 系列详情页及其操作、上下文、失败任务、元数据审核、关系、刮削；
- 自定义字段、作品群视图、识别面板、审核面板；
- 单个和批量的系列元数据编辑；
- 设置封面和上传封面。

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
- [ ] 上传封面时，请求体直接用 `FormData`，不手动设置 `Content-Type`，否则会丢掉 multipart 的 boundary。测试断言：请求体是 `FormData`，请求头里没有手动设置的 `Content-Type`。
- [ ] 元数据编辑遇到冲突（409），以及批量编辑从错误响应体里读出选择结果，这两个分支照旧。测试覆盖。
