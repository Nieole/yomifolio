# 10: 快捷键面板改成原生模态

**What to build:** 用快捷键打开快捷键面板后，焦点限制在面板内，背景对读屏软件隐藏；按 Esc 关闭后，焦点回到原来的位置。面板打开期间，全局快捷键让位。布局保持现状：手机上铺满全屏，桌面上居中。

**Blocked by:** 09（弹窗改用原生 `<dialog>`）

**Status:** ready-for-agent

- [ ] 快捷键面板改用和 09 相同的原生模态 dialog 机制（可以复用弹窗外壳，也可以用同一套逻辑），删掉它挂在 window 上的 Esc 监听。
- [ ] 面板计入 `isAnyModalOpen()`。
- [ ] 测试：打开后以模态方式呈现；Esc 经 `cancel` 关闭面板；面板打开期间全局快捷键不响应。
- [ ] 真浏览器验证：Tab 走不出面板，关闭后焦点归还。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
