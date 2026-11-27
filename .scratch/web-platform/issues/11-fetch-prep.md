# 11: fetch 迁移准备：小工具函数与 fetchStub

**What to build:** 后面的票要在各调用处直接改用 fetch，本票先把它们需要的公共部件准备好。迁移期间会同时存在 axios 和 fetch 两种调用，它们抛出的错误都要能被正确识别。

用户能看到一处变化：请求超时或网络断开时，提示显示本地化的兜底文案，不再是英文的传输层报错。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 新增几个不包装 `fetch` 的小函数：
  - `csrfHeaders()`：有 CSRF 令牌时返回带 `X-CSRF-Token` 的头对象；
  - `REQUEST_TIMEOUT_MS`：默认超时，30 秒；
  - `HttpError`：带 `status` 和 `body`；
  - `throwIfNotOk(res)`：响应不是 2xx 时，读出响应体（能解析成 JSON 就用 JSON，否则用文本），然后抛出 `HttpError`；
  - `isCancel(err)`：错误是 `AbortError` 时为真；
  - `query(params)`：过滤掉值为 `undefined` 或 `null` 的键再生成查询串。值类型限定为 string、number、boolean、null、undefined。
- [ ] `getApiErrorMessage` 按 spec 的规则取文案：
  - `HttpError`：取响应体里的 `error` 字段，没有就用兜底文案；
  - `TypeError`、`TimeoutError`、`AbortError`：用兜底文案；
  - 其他 `Error`：取它的 `message`；
  - 其余：用兜底文案。

  迁移期间这套规则同样作用于 axios 错误：axios 的无响应错误也返回兜底文案。
- [ ] 离线访问判断和存储故障识别这两处共享的错误判断，要同时认得 axios 错误、`HttpError` 和传输层错误。
- [ ] 新增测试工具 `fetchStub`：
  - 用 `vi.stubGlobal` 替换 `fetch`，按「请求方法 + 路径」匹配，返回真实的 `Response`；
  - 能断言请求体；
  - 改写类请求没带 `X-CSRF-Token` 时，测试直接失败。
- [ ] 用表驱动单测覆盖上面这些函数（覆盖范围见 spec 第 3 层），也覆盖 `fetchStub` 自己的 CSRF 检查。
- [ ] 本票不迁移任何调用处，现有测试全部照旧通过。
- [ ] CHANGELOG 记一条：超时和断网时显示本地化提示。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
