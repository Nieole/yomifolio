# 11: 发请求 module

**What to build:** 离线同步补上语言头与超时。调用方只说方法、路径、请求体和期望的视图就能发 JSON 请求，语言头、CSRF、超时、会话过期通知与解码都不会被漏掉。

上下文见本目录 `spec.md`「发请求 module」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 在现有 http module 里新增发请求函数：接收方法、路径、查询参数、请求体与期望的生成视图类型；带语言头，写请求带 CSRF；有 signal 用 signal，否则默认挂 `REQUEST_TIMEOUT_MS`；失败时抛带响应体的 `HttpError`，会话过期时发出通知；JSON 解码。不缓存，不管生命周期。
- [ ] 只管 JSON 路由；二进制请求与 beacon 不在范围内。
- [ ] 首批接入者：离线同步改用它，删掉它自拼 CSRF 的那一份。
- [ ] 测试（先例：现有 http 测试 + fetchStub）：读与写各自带的头；给 signal 与不给 signal 时的超时；会话过期通知；解码；失败带响应体与拒绝码。
- [ ] `mm-adr-0020` 里「调用处照旧直接写 fetch」改为「调用处经发请求 module 发出」；http module 文件头同步。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
