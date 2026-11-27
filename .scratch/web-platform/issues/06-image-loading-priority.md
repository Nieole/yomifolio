# 06: 长列表图片懒加载，大封面优先加载

**What to build:** 浏览较长的合集、合集快照或阅读清单时，屏幕外的封面等快滚到时才加载。打开系列详情时，大封面优先加载。仪表盘首屏「继续阅读」的封面照旧立即加载。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 合集详情的封面网格、合集快照弹窗的列表、阅读清单列表的封面，加上 `loading="lazy"`。
- [ ] 系列详情页的大封面加上 `fetchpriority="high"`，不支持的浏览器会忽略它。
- [ ] 仪表盘、两个搜索弹窗、阅读器的图片不动。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
