# 01: 兼容下限落地

**What to build:** 浏览器兼容下限（mm-adr-0018）有了决策记录，构建配置也照着执行。以后升级 Vite，语法下限不会再被悄悄抬高。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] mm-adr-0018（draft）和 AGENTS.md 里指向它的那句话随本票一起提交。
- [ ] Vite 构建配置显式把 `build.target` 写死为 `chrome111`、`edge111`、`firefox128`、`safari16.4`、`ios16.4`，不再依赖默认值；旁边的注释引用 mm-adr-0018。
- [ ] `npm run build` 通过，产物在无头 Chrome 里能正常打开资料库首页。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
