# 09: 弹窗改用原生 `<dialog>`

**What to build:** 凡是用共享弹窗外壳的弹窗，以下行为都交给浏览器：

- 焦点限制在弹窗内；
- 背景不可操作，且对读屏软件隐藏；
- 按 Esc 关闭；
- 关闭后焦点归还；
- 多层弹窗的叠放。

下面这些行为保持不变：

- 外观；
- 点遮罩关闭；
- 打开时焦点落在第一个输入框；
- 打字时焦点不会被抢走；
- 组字时按 Esc 不关弹窗；
- 弹窗打开期间全局快捷键让位。

后打开的弹窗总压在先打开的弹窗和抽屉上面。

**Blocked by:** 08（toast 与浮层出口）、02（组字时 Esc 不关弹窗）

**Status:** done

- [x] **结构**：`ModalShell` 渲染一个铺满视口、背景透明、用 `showModal()` 打开的 `<dialog>`，现有的遮罩、分块模糊和面板原样放在里面。
  - `::backdrop` 设为透明；
  - 浏览器给 dialog 的默认样式全部清掉；
  - `display` 只在打开时设置；
  - 防止背后页面滚动改用 `overscroll-behavior` 的 CSS 写法，不再锁 `html` 或 `body` 的 `overflow`。
- [x] **点遮罩关闭**：仍由遮罩层处理，`closeOnBackdrop` 的语义不变。不使用 `closedby`。
- [x] **打开状态只由调用方的 `open` 决定**：
  - 外壳阻止 `cancel` 的默认行为，改为调用 `onClose`；
  - 浏览器绕过 `cancel` 直接关闭时，外壳在 `close` 事件里调用 `onClose`；如果调用方仍保持打开，就重新 `showModal()`。
- [x] **组字**：外壳记录自身子树里从 `compositionstart` 到 `compositionend` 的组字状态，组字期间阻止 `cancel`，沿用 02 的行为。
- [x] **焦点**：
  - 初始焦点规则不变，在 `showModal()` 之后执行：先找第一个可用的输入控件，没有就找第一个可聚焦元素，再没有就聚焦面板；
  - 外层重渲染时不重新设置焦点；
  - 卸载前先调用 `close()`，让浏览器归还焦点。
- [x] **删除旧机制**：删掉手写的焦点陷阱、Tab 处理、document 上的按键监听、`body` 滚动锁和栈顶判定。`isAnyModalOpen()` 改为统计打开的弹窗数，全局快捷键照旧让位。
- [x] **删除属性**：删掉 `closeOnEsc` 和 `zIndexClassName`；确认框里的透传和各个调用方同步更新。
- [x] **出口**：08 的 toast 和浮层出口在原生 dialog 下照常工作，提示和浮层显示在弹窗之上，并且可以操作。
- [x] **dialog 桩**：vitest 全局 setup 加上 dialog 桩，只在 `HTMLDialogElement` 存在时生效，node 环境下什么都不做，不改变「默认 node、按文件切 jsdom」的分层。
- [x] **改写 `ModalShell` 测试**：
  - 保留：初始焦点、重渲染不抢焦点、`cancel` 转交 `onClose`、调用方保持打开时不关、组字中 `cancel` 被阻止、`isAnyModalOpen()`；
  - 删除：Tab 循环、焦点归还、滚动锁、栈顶判定，这几条改到真浏览器里验。
- [x] **真浏览器验收**：用无头 Chrome；WebKit 按 spec 第 4 层的规则尽力补验，需要 sudo 就停下来问用户。验证：
  - Tab 走不出弹窗；关闭后焦点回到打开它的按钮；
  - 多层弹窗下一次 Esc 只关最上层；点遮罩能关闭；
  - 提示和浮层显示在弹窗之上；
  - 组字时按 Esc 不关弹窗；
  - 背后页面不跟着滚动。

  验收记录写在本目录。
- [x] CHANGELOG 记一条：弹窗的键盘与读屏支持。
- [x] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。

## Comments

- 未经 WebKit 验证：这台机器缺 Playwright WebKit 依赖的系统库，用户决定不验。真浏览器验收只在无头 Chrome 上做，见本目录的验收记录。
