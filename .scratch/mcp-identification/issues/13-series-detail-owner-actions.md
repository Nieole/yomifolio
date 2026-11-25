# 13: 系列详情页的人工操作与识别状态筛选

**What to build:** 所有者可以在系列详情页撤换识别；在手动搜索弹窗里挑中条目，就完成这个系列的识别；在资料库里可以按识别状态筛选系列。

**Blocked by:** 07 识别后的元数据补充

**Status:** done

- [x] 详情页撤换识别（人可以撤换任何识别）：旧条目记为排除候选；撤回旧识别带来、之后没被改动的字段；再按新识别补充。
- [x] 单系列手动搜索弹窗：挑中条目即记为人工确认的识别，写入改为按 07 的补充策略执行，不再生成提案。
- [x] 资料库浏览的筛选条件增加识别状态，可以与现有条件组合使用。
- [x] 新的响应结构纳入生成契约，无漂移。
- [x] 前端组件测试和后端集成测试覆盖上述三项。
- [x] 后端门禁、前端 test/build/lint 通过；提交时附 UI 截图。

## Comments

UI 截图：
- 详情页识别区（撤换、排除候选）：/tmp/claude-1000/-home-alex-workboox-yomifolio/bb3f0b64-fa45-43b8-ae1a-85e63188106c/scratchpad/screenshots/13-detail-identification.png
- 资料库识别状态筛选（与连载状态组合）：/tmp/claude-1000/-home-alex-workboox-yomifolio/bb3f0b64-fa45-43b8-ae1a-85e63188106c/scratchpad/screenshots/13-library-identification-filter.png
- 手动搜索挑中后的提示：/tmp/claude-1000/-home-alex-workboox-yomifolio/bb3f0b64-fa45-43b8-ae1a-85e63188106c/scratchpad/screenshots/13-manual-pick-toast.png
