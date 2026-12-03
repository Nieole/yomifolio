# 19: AI 分组审核接入审阅队列

**What to build:** AI 分组批量裁决遇到部分失败时与提案审核一致：继续执行、失败的保留标记、汇总带原因。单个合集裁决和保存草稿后，条目就地更新；应用后，审核计数与合集列表都刷新。

上下文见本目录 `spec.md`「审阅队列」。

**Blocked by:** 18

**Status:** done

- [x] AI 分组 adapter：逐条提交藏在 adapter 内部，结果映射进 6 桶汇总；不允许标记非待处理条目。
- [x] 单条裁决与保存草稿经队列，用答复里的权威条目就地替换。
- [x] 应用时声明 collections 与 reviews 的失效。
- [x] 页面删除自己那份无限滚动、标记、跳转与执行实现，以及重复的时序坑注释。
- [x] 测试：部分失败、汇总、就地替换、失效；收件箱竞态测试的剩余部分改对着队列测。
- [x] CHANGELOG 记一笔（可与 18 合并）。
- [x] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 结案（2026-12-03）：用户定在本批追加（x5）：后端应用单个候选合集只推 collections，整条审核因此落定时才带 reviews；驳回让审核落定时推 reviews。前端声明的失效不变。
