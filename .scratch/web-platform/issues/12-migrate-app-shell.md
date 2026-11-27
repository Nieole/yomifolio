# 12: 迁移：全站外壳

**What to build:** 这些全站共用的部分改为直接用 fetch，行为不变：

- 认证：登录、状态查询、修改账户和密码；
- 主布局里的操作，例如清理；
- 全局搜索；
- 资料库路径迁移弹窗及其后续操作、恢复弹窗；
- 语言偏好的保存。

全局搜索在服务端卡住时，30 秒后提示失败；用户接着输入时，旧请求被静默放弃。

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
- [ ] 认证的几个特殊分支照旧，测试覆盖：
  - 状态查询返回 401；
  - 修改账户失败但已提交；
  - 修改密码失败但已提交、需要重新登录。
- [ ] 全局搜索用自己的 `AbortController` 挂定时器做超时，用一个本地变量记下是不是超时触发的，不靠中止原因来区分。超时时提示失败；被新输入打断时静默放弃。测试覆盖这两种情形。
