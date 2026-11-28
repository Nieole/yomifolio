# 10 验收：快捷键面板改成原生模态

结论：通过。27/27 项全部在无头 Chrome 里实测通过。另外附带验了用户追加的「Ctrl+K 在弹窗打开时让位」。**未经 WebKit 验证**：用户决定这一批不验 WebKit。

## 环境

- 浏览器：Google Chrome 150，无头模式（`--headless=new`），带上这台机器访问回环地址必须的那组参数（共享笔记 `browser/cdp.mjs` 的 `launch()`），用 DevTools 协议驱动。
- 被测对象：本分支 `web/dist` 的构建产物，用 `browser/serve.mjs` 伺服，`/api` 用默认桩应答。不需要额外的桩，也不需要组件页。
- 脚本、输出和截图都在共享笔记目录 `/tmp/claude-1000/-home-alex-workboox-yomifolio/1d755b41-8337-489e-a910-f9608aa42d31/scratchpad/web-platform-notes/` 下：
  - `scripts-10/acceptance-10.mjs`：验收脚本，每项打印一行 PASS/FAIL，`--only <分节名>` 只跑一节；
  - `scripts-10/acceptance-10.out`：本分支最终构建的输出；
  - `scripts-10/acceptance-10.base.out`、`acceptance-10.base-ctrlk.out`：修改前构建（集成分支）的对照；
  - `scripts-10/acceptance-10.nostop.out`：去掉面板 `?` 处理里 `stopPropagation` 的对照；
  - `scripts-10/focusring-probe.mjs`：打开面板后焦点框的探针；
  - `screens/10/`：截图。`base-ref/` 是修改前的面板截图。

## 验了什么

| 验收项 | 怎么验 | 结果 |
|---|---|---|
| 对照：没有弹窗时快捷键照常 | 焦点不在输入框里，按 `[`、Ctrl+K | `[` 让侧栏从 256 折叠到 72，再按一次恢复；Ctrl+K 打开全局搜索 |
| 以原生模态打开 | 点顶栏的「键盘快捷键」按钮，数 `dialog:modal`，读可访问名称和描述 | 1 个模态 dialog，名称「键盘快捷键」，描述「按 ? 打开本面板；按 Esc 关闭。」 |
| 焦点移进面板 | 打开后读 `document.activeElement` | 落在面板本身（`tabindex="-1"` 的面板容器） |
| 背景对读屏软件隐藏 | `Accessibility.getPartialAXTree` 读 `main`、`header` | 两者都是 ignored，原因是 `activeModalDialog` |
| Tab 走不出面板 | 连按 Tab 10 次、Shift+Tab 6 次 | 依次是「关闭」按钮、`BODY`，交替出现，从不落到背景元素上。面板里唯一可 Tab 到的控件就是「关闭」；`BODY` 是焦点离开文档、去了浏览器界面，见 `browser-check.md` |
| 打开期间全局快捷键让位 | 焦点放在面板的「关闭」按钮上，依次按 `/`、Ctrl+K、`[`、`g s` | 仍只有面板这一个模态，路径仍是 `/library/1`，侧栏宽度不变，没有出现搜索框 |
| Esc 关闭、焦点归还 | 按 Esc | 面板关闭，焦点回到顶栏的「键盘快捷键」按钮 |
| `?` 打开、再按 `?` 关闭、焦点归还 | 焦点放在侧栏的「概览」链接上，按 `?`，再按 `?`，等 500ms | 面板打开后又关闭，且没有被重新打开；焦点回到「概览」链接 |
| 点面板里的文字后 `?` 仍能关闭 | 打开面板，点页脚提示文字，再按 `?` | 点完焦点仍在面板里（面板容器），`?` 关闭面板 |
| 点遮罩关闭 | 点视口左上角 (10, 10) | 面板关闭，焦点回到打开它的按钮 |
| 手机上铺满全屏 | Pixel 模拟（412×915），按 `?` 打开 | 面板矩形是 (0, 0, 412, 915)，与视口相同；Esc 关闭 |
| 外观不变 | 修改前后的构建各截一张桌面和 Pixel 下打开的面板，逐像素比较 | Pixel 截图完全相同；桌面截图只在背景模糊区域有低于 16/255 的细微差异，面板一致 |
| Ctrl+K 在别的弹窗里让位（用户追加） | 打开「添加资料库」弹窗，焦点在名称输入框时按 Ctrl+K；再把焦点放到弹窗的「关闭」按钮上按一次 | 两次都仍只有「添加资料库」这一个模态，没有叠出搜索弹窗；Esc 照常关闭，焦点回到「添加新资料库」按钮 |
| 没有异常 | 统计页面上的未捕获异常和服务日志里的 `MISS` | 都没有 |

## 对照

- **修改前的构建**（`acceptance-10.base.out`）：面板不是 `<dialog>`，凡是按 `:modal` 判定的项都失败，这在意料之中。单独跑 Ctrl+K 那一节（`acceptance-10.base-ctrlk.out`）：在「添加资料库」弹窗里按 Ctrl+K，模态变成 `["添加资料库","全局搜索"]`，又叠了一个搜索弹窗，这就是用户追加修的问题。
- **去掉 `stopPropagation` 的构建**（`acceptance-10.nostop.out`）：面板里按 `?` 后，面板关了又被重新打开，焦点留在新打开的面板里。原因是真实按键在两个监听器之间会清空微任务：React 在面板的 `keydown` 处理完之后就卸掉了面板，弹窗登记随之注销，window 上的全局快捷键监听再收到这个 `?`，以为没有弹窗，就把面板又打开了。jsdom 里的 `fireEvent` 是脚本派发的，监听器之间不清微任务，组件测试复现不了这个问题，所以只在真浏览器里验。

## 验收中发现并在本票修掉的问题

- 面板容器带 `tabindex="-1"`，它也是浏览器打开模态 dialog 时给焦点的落点。用 `?` 打开时，Chrome 判定容器 `:focus-visible`，整个面板外面画了一圈焦点框（`focusring-probe.mjs` 读到 `outline: auto`）。修改前打开面板根本不移动焦点，没有这圈框。容器本身不可操作，于是给它加了 `outline-none`。之后再跑探针，outline 是 `none`，截图和修改前一致。

## 未经 WebKit 验证

用户决定这一批不做 WebKit 验收。
