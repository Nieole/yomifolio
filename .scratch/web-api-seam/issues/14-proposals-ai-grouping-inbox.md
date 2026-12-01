# 14: 提案审核、AI 分组审核、审核收件箱与批量编辑

**What to build:** 提案审核、AI 分组审核、审核收件箱与系列批量编辑经 adapter 下发视图，前端换成生成类型。裁决失败时显示本地化说明。AI 分组审核仍由后端返回权威裁决结果（mm-adr-0014）。

上下文见本目录 `spec.md`「类型化 JSON 路由 adapter」「拒绝目录与错误文案」。

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] 提案审核（列表、详情、裁决）、系列元数据审核、AI 分组审核、审核收件箱、批量编辑、手动作品群重建经 adapter 登记，移出未迁移名单。
- [ ] AI 分组等按功能写的错误翻译改为拒绝表，带中英文案键，不再把 `err.Error()` 发给用户。
- [ ] 前端审核中心、提案审核、AI 分组审核消费处改用生成类型；新夹具用共享构造器。
- [ ] 后端测试穿过 `Host.SetupRoutes`；前端渲染测试（含现有的审核消费者测试）照旧通过。
- [ ] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
