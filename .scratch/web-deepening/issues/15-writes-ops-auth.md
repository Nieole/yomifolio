# 15: 写迁移：运维与认证

**What to build:** 资料库路径迁移、恢复、任务中心的控制动作、登录、登出、初始化与强制改密都经发请求 module；在 React 生命周期之内的写经写动词。会话过期通知只从一处发出。

上下文见本目录 `spec.md`「取数原语：写与结局」「发请求 module」。

**Blocked by:** 10, 11

**Status:** ready-for-agent

- [ ] 路径迁移、恢复弹窗与任务观察里的写改用写动词。
- [ ] 认证提供者与认证工具里的请求改用发请求 module；不在任何原语作用域内的，用默认超时。
- [ ] 会话过期通知只由发请求 module 发出。
- [ ] 现有认证与会话过期测试照旧通过。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
