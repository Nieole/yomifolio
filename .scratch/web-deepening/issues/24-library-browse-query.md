# 24: 资料库浏览查询 module

**What to build:** 资料库页的筛选、排序、关键词、翻页与连续加载行为不变；改查询回第 1 页、切换分页模式从头开始、套用视图时清空关键词与识别状态，这些规则改由一个 module 持有。

上下文见本目录 `spec.md`「资料库浏览查询」。

**Blocked by:** 08, 09, 11

**Status:** ready-for-agent

- [ ] 浏览查询 module 持有：查询值；URL 与本地存档的水合与写回；两条规则；结果（列表、总数、状态、重取、就地修补）。页面只拿到当前查询、按补丁修改、重置、套用视图、翻页与结果。
- [ ] 原来的系列取数 hook 降为它的内部 module，作为内部 seam 保留。
- [ ] 追加模式编进游标作用域。删除：依赖分页模式的 effect 及其 eslint-disable；筛选变化时重置分页的 hook；用户改动计数器；只写不读的已加载页 ref。
- [ ] 持久化行为不变：URL 优先级不变；本地照旧存关键词、页码与识别状态。
- [ ] 读请求经发请求 module；在途去重保持不存结果。
- [ ] 测试对着 module（MemoryRouter + fetchStub + localStorage）：水合优先级、写回、改查询回第 1 页、切换模式重置、视图快照规则、刷新已加载范围。原先需要补齐 14 个参数夹具的测试改写。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
