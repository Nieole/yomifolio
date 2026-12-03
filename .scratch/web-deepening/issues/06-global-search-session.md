# 06: 全局搜索会话持有键盘选择与选中后导航

**What to build:** 全局搜索里上下键移动高亮、回车打开、Esc 关闭、输入法合成时不误触发，行为不变；这些行为改由搜索会话持有，测试不再挂整个 Layout。

上下文见本目录 `spec.md`「全局搜索会话」。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] 搜索会话持有：高亮在列表边界内移动；空列表回车无动作；Enter 选中；Esc 关闭；输入法合成期间忽略按键；命中翻译成目的地（系列进系列页，书进阅读器）；关闭与重置。会话自己导航。
- [x] Layout 只负责打开与关闭弹窗，删除它里面的按键与选中处理。
- [x] SearchModal 直接拿会话对象，不再把 14 个字段摊成 17 个 props。
- [x] 搜索规格补一句：键盘选择与选中后导航由搜索会话持有。
- [x] 测试对着会话（MemoryRouter + fetchStub）：上下边界、空列表回车、选中系列与书之后的地址、Esc 关闭并重置、合成中的回车被忽略。原先为测键盘选择而挂 Layout 的测试改写或删除。
- [x] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 结案（2026-12-03）：用户定 Esc 只关闭弹窗、保留输入，不重置；测试照此断言。
