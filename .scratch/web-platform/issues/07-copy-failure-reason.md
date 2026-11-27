# 07: 复制失败时说明原因

**What to build:** 所有复制按钮失败时都会告诉用户，包括 KOReader 同步密钥、连接地址、基础地址、书路径、日志原文和 MCP 接入地址。页面不在安全上下文时（比如用局域网 HTTP 访问），提示直接说明「复制需要 HTTPS 或 localhost」。HTTPS 下复制成功和失败的提示保持现状。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 复制失败时给出反馈。已经用 toast 提示的地方继续用 toast；日志原文和 MCP 接入指南这两处原本只在按钮上显示「已复制」，失败时也在按钮原位显示失败状态。MCP 接入指南不再静默失败，日志原文不再只打 console。
- [ ] 失败且 `!isSecureContext` 时，用一条新词条说明原因，中英两份都要加；否则沿用现有的失败文案。
- [ ] 不引入 `execCommand` 兜底。
- [ ] 组件测试：去掉剪贴板、把 `isSecureContext` 设为 false，断言提示的是具体原因；在安全上下文里让 `writeText` 被拒绝，断言提示的是通用失败文案。
- [ ] CHANGELOG 记一条：复制失败时说明原因。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
