# 02: 前端现成缺陷四处：失败文案、审核中心资料库筛选、AI 分组汇总、系列页重搜

**What to build:** 断网或超时时，提示不再写成「刮削失败: 刮削失败」；审核中心两个标签页的资料库下拉列出全部资料库；AI 分组批量裁决的汇总不再缺「部分完成」的数；系列页连点重搜只采用最后一次结果。

上下文见本目录 `spec.md`「先行修复」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 10 处「`${t(k)}: ${getApiErrorMessage(err, t(k))}`」改为 `getApiErrorMessage(err, t(k))`：系列编辑保存、系列动作两处、系列刮削四处、提案裁决两处、资料库卡片重扫。服务端给了原因就显示原因，没给就显示操作自己的失败文案（`web/SPEC.md`）。
- [ ] 把重复文案写进断言的两处测试，改为断言上面那条规则；有原因与无原因的答复各一条。
- [ ] 提案审核与 AI 分组审核无条件从 Layout 的 outlet context 读资料库列表；删除 `embedded` prop、独立页分支、包住 `useOutletContext` 的 try/catch 与 eslint-disable；审核中心的嵌入调用随之简化。
- [ ] AI 分组批量汇总传上 `partial` 与其余计数的真实值，提示里不再出现空值。
- [ ] 系列页重搜（含翻页）改为最新者胜：先发后到的响应不覆盖新结果，也不弹旧提示。
- [ ] 测试：两页的资料库下拉列出 Layout 提供的资料库；AI 汇总文本包含全部计数；连点两次重搜时先发后到的响应被丢弃。
- [ ] CHANGELOG 记一笔。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
