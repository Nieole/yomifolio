# 03: HTTP 下也能生成请求标识

**What to build:** 用局域网 HTTP 访问时，页面不在安全上下文里，但元数据操作页的「撤销」（撤销一次元数据补充）和 MCP 操作的「清理」照样能用。离线阅读进度在任何浏览器里都会带上合规的事实标识。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 新增共享函数 `randomId()`，返回 UUID v4 字符串：有 `crypto.randomUUID` 时用它，没有就用 `crypto.getRandomValues` 拼出来。
- [ ] 撤销的请求键、清理的请求键，以及离线阅读进度 `fact_id` 的兜底写法，都改用 `randomId()`。智能书架筛选条件用的本地 ID 不动。
- [ ] 测试：在去掉 `crypto.randomUUID` 的环境里，元数据操作页点「撤销」和「清理」，仍然会发出带 `request_key` 的请求，且键是 1–80 个可打印 ASCII 字符；离线进度条目带有 `fact_id`，不超过 128 个可打印 ASCII 字符。
- [ ] CHANGELOG 记一条：局域网 HTTP 下可以撤销和清理。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
