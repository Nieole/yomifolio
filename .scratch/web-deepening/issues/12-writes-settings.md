# 12: 写迁移：设置家族

**What to build:** 设置里的写都经写动词与发请求 module：标签改名、合并与删除，用户管理，元数据操作的撤销与清理，维护动作，MCP 凭据，KOReader，配置保存，连接测试。离页或换用户后不会再弹迟到的提示。

上下文见本目录 `spec.md`「取数原语：写与结局」「发请求 module」。

**Blocked by:** 01, 10, 11

**Status:** done

- [x] 上面列的写全部改用写动词加发请求 module；不再用 `follow` 发写，不再手挂超时、手拼请求头。
- [x] 需要广播的写声明失效，取代手写的失效调用。
- [x] 只为写存在的实例（`writes`、`saves`、`actions` 一类）并入所在 hook 的读实例，或按作用域合并。
- [x] 现有设置测试照旧通过；新增或调整的测试断言可观察结果。
- [x] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 结案（2026-12-03）：连接测试 `POST /api/system/test-llm` 不改服务端状态、可中止，保留用 `run`，不算写。
