# 08: toast 与浮层显示在最上层弹窗里

**What to build:** 弹窗打开期间：

- 操作产生的提示渲染进最上层弹窗自己的出口；
- 从弹窗里打开的锚定浮层挂进这个弹窗。

读屏软件对每条提示只读一遍。弹窗关掉后，还挂着的提示回到页面上的出口照常显示，但不再重复播报。

这一步在现有弹窗实现上就能验证，是为 09 改用原生 dialog 做准备。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] ToastProvider 把提示渲染到最上层的出口。出口有两种：body 上一个一直存在的出口；每个弹窗外壳打开时各创建一个。每个出口都是 `aria-live` 区域。
- [ ] 一条提示只在它第一次出现的出口里播报。换到别的出口后，放进 `aria-hidden` 容器里照样显示。
- [ ] 锚点在弹窗里时，锚定浮层挂进这个弹窗；否则挂到 body。
- [ ] 组件测试：把 `ModalShell` 和 ToastProvider 一起渲染，验证：
  - 提示出现在弹窗的出口里；叠了多层时出现在最上层；
  - 关掉弹窗后提示回到 body 的出口，并且在 `aria-hidden` 容器里；
  - 没有弹窗时行为照旧；
  - 从弹窗里打开的浮层挂在弹窗内。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
