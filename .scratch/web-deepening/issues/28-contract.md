# 28: 收口：旧写法清零

**What to build:** 前端的 JSON 请求只剩一种写法，写请求也只剩一种写法；测试替身不再逐个检查请求头。

上下文见本目录 `spec.md`「取数原语：写与结局」「发请求 module」「规格与文档」。

**Blocked by:** 12, 13, 14, 15, 16, 18, 19, 20, 21, 23, 24, 26, 27

**Status:** ready-for-agent

- [ ] 全仓核对：JSON 请求不再手拼语言头与 CSRF（二进制与 beacon 除外）；没有用 `follow` 发的写；没有手写作用域 ref；没有按 `T | undefined` 使用 `run`/`follow` 返回值的地方。
- [ ] 测试替身里逐个检查语言头与 CSRF 头的校验删除，或收窄到只查二进制请求。
- [ ] `web/SPEC.md` 里「请求经 http」一节按发请求 module 改写，与 `mm-adr-0020`、http module 文件头一致。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --full`。
