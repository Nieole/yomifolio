# 08: 资料库筛选的 URL 序列化与解析放在同一处

**What to build:** 资料库页的筛选写进 URL 与从 URL 读回由同一处代码负责，往返测试测的是真实代码。行为不变，是资料库浏览查询（24）的预备重构。

上下文见本目录 `spec.md`「资料库浏览查询」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] URL 序列化从筛选 hook 的 effect 里移出，和现有解析放在同一个 module；筛选 hook 的写回调用它。
- [ ] 往返测试改为测这对真实函数，删掉测试里复制的那份序列化。
- [ ] 现有行为由测试守住：等于默认值的键不写进 URL；URL 里出现任意一个筛选键就整体以 URL 为准。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
