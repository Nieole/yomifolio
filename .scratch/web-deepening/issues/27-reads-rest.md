# 27: 读迁移：仪表盘、统计、编排与其余

**What to build:** 仪表盘、统计、合集、阅读清单、整理、作品群图、离线书架等剩下的 JSON 读请求都经发请求 module。行为不变。

上下文见本目录 `spec.md`「发请求 module」。

**Blocked by:** 11, 14

**Status:** ready-for-agent

- [ ] 这一家族的 JSON 读不再手拼语言头，也不再手写 `throwIfNotOk` 与 `as T`。
- [ ] 二进制请求与 beacon 照旧直接 `fetch`，要带的头显式写出。
- [ ] 现有测试照旧通过。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
