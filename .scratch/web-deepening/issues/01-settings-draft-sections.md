# 01: 设置草稿分区名单只定义一次，MCP 有未保存标记与冲突横幅

**What to build:** 管理员在 MCP 接入设置里改了没保存，导航上出现未保存标记，离开时被拦下确认；配置在别处被改过时出现冲突横幅和「重新读取本分区」入口。连接开关遇到配置已在别处被改时，界面说明情况并自动重新读取，不再报笼统的保存失败。

上下文见本目录 `spec.md`「设置分区」「先行修复」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 「有草稿与保存条的分区」只在设置编辑器的分区定义里列一次：library、media、ai、mcp、koreader。connections 不在其中，旁注写明它即时保存、没有草稿。
- [ ] 导航脏点、离页拦截（含 beforeunload）、冲突横幅都读这份名单；删除 provider 与设置页里各自硬编码的名单。
- [ ] `/settings/mcp`：改草稿后导航出现脏点、离页被拦；服务端版本变化且本分区脏时出现冲突横幅，「重新读取本分区」丢弃草稿并读回服务端值。
- [ ] connections 收到 `version_changed`：重新读取配置并提示「配置已在别处改过，已重新读取，请再操作一次」（中英文案进 locale）。`config_invalid` 的提示不变。
- [ ] 编辑器 context 去掉 `showToast`，页面自取 `useToast()`。
- [ ] 测试：MCP 的脏点、离页拦截、冲突横幅与重新读取（扩展现有 MCP 配置测试）；connections 版本冲突后重读与提示；名单里的每个分区都有脏点与冲突（表驱动）。
- [ ] CHANGELOG 记一笔。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
