# 25: 智能书架编辑草稿复用查询值类型

**What to build:** 合集页编辑智能书架与资料库保存视图用同一套查询值与规范化，空值与数字的转换只在表单边缘做一次。行为不变。

上下文见本目录 `spec.md`「资料库浏览查询」。

**Blocked by:** 24

**Status:** ready-for-agent

- [ ] 合集页的 14 个字符串状态改为一个查询值；提交与回填用资料库浏览查询的规范化函数。
- [ ] 测试：编辑往返（读入、编辑、提交出去的请求体）与资料库保存视图一致。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
