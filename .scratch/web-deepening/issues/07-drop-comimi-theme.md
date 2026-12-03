# 07: 去掉 Comimi 阅读主题，偏好作为一个对象传递

**What to build:** 阅读器只有一套功能完整的外观，设置抽屉里不再有主题切换；之前选过 Comimi 的读者照常打开阅读器，得到完整的那一套。

上下文见本目录 `spec.md`「阅读会话」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 删除 Comimi 主题、主题 props 类型、基础主题这层转手和主题切换设置项；阅读器直接渲染基础阅读器。
- [ ] 删除 comimi 依赖与它的懒加载分块配置；第三方许可清单与通知随之更新，跑许可通知检查。
- [ ] 偏好里存的旧主题值不再读取；存过 comimi 的读者打开阅读器得到基础阅读器（测试覆盖）。
- [ ] 设置抽屉与阅读器直接拿偏好对象，不再逐项转手 13 对值与 setter。
- [ ] 删除只为 Comimi 存在的样式与文案键。
- [ ] `web/SPEC.md` 与阅读器规格里涉及主题的内容同步。
- [ ] CHANGELOG 记一笔：Comimi 主题移除。
- [ ] 构建产物里不再有 comimi 分块。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
