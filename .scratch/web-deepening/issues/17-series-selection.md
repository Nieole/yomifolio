# 17: 系列选择规则收进选择 module

**What to build:** 系列页全选只选当前显示的书，选中卷等于选中卷里的书且不重复，批量操作后退出选择模式。行为不变，规则改由选择 module 持有。

上下文见本目录 `spec.md`「系列工作区」里的选择一项。

**Blocked by:** 09

**Status:** ready-for-agent

- [ ] 选择 module 接收当前可见的书与卷，持有三条规则：全选范围等于当前渲染出来的书；选中卷时展开成书并去重；批量后先关选择模式再清空。它不再导出原始 setter。
- [ ] 系列页删除这些规则的内联实现。
- [ ] 卷视图全选范围的测试改为对着选择 module，不再整页渲染。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
