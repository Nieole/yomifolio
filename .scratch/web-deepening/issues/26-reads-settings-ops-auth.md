# 26: 读迁移：设置、运维与认证

**What to build:** 设置、任务与日志、维护、路径迁移与恢复、认证里的 JSON 读请求都经发请求 module。行为不变。

上下文见本目录 `spec.md`「发请求 module」。

**Blocked by:** 11, 12, 15

**Status:** ready-for-agent

- [ ] 这一家族的 JSON 读不再手拼语言头，也不再手写 `throwIfNotOk` 与 `as T`。
- [ ] 二进制请求与 beacon 照旧直接 `fetch`，要带的头显式写出。
- [ ] 现有测试照旧通过。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
