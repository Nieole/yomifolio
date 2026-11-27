# 02 验收：拼音组字期间不响应按键

结论：通过。修复后的构建 19/19 项通过（连续三次）。同一脚本对修复前的构建跑出 0/10，说明这些检查确实能区分修复前后。

## 环境

- 浏览器：Google Chrome 150.0.7871.114，无头模式（`--headless=new`），加上这台机器访问回环地址必须带的那组参数（见共享笔记 `browser/cdp.mjs` 里的 `LOOPBACK_FLAGS`）。通过 DevTools 协议驱动，没有用 puppeteer。
- 页面：本分支 `web/dist`（`npm run build` 产物），用笔记目录下的 `browser/serve.mjs` 提供静态文件，并模拟 `/api` 接口。
- 本票额外的接口模拟放在 `scripts-02/stubs.ime.mjs`：
  - `/api/search` 不管查询词，固定返回 3 条结果。这样组字过程中结果列表一直在，回车和方向键才有东西可操作；否则检查会空过。
  - 另外模拟了任务中心、批量编辑两个接口。
- 对照组：集成分支工作树里的 `web/dist`，从 `main` 构建，产物里没有 `isComposing`。
- 脚本和输出都在共享笔记目录 `/tmp/claude-1000/-home-alex-workboox-yomifolio/1d755b41-8337-489e-a910-f9608aa42d31/scratchpad/web-platform-notes/` 下：
  - `scripts-02/ime-acceptance.mjs`：验收脚本；
  - `scripts-02/fixed-build.out`：修复后的输出；
  - `scripts-02/base-build.out`：对照组的输出；
  - `screens/02/`：截图，对照组的截图在 `screens/02/base/`。

## 组字的模拟方式

- `Input.imeSetComposition`：开始或更新组字。
- `Input.insertText`：上屏候选词，并结束组字。
- 组字中的按键用 `Input.dispatchKeyEvent` 的 `rawKeyDown` 发出，只发按下，不带字符。每类按键跑两遍：
  - 普通键码：页面收到的 `isComposing` 为 true；
  - `keyCode 229`：真实输入法吃掉按键时报的就是这个键码。
- 另跑一遍 Safari 的顺序：先上屏、派发 `compositionend`，再派发键码 229 的回车。这时 `isComposing` 已经是 false。
- 批量编辑的每项检查都附上页面实际收到的 keydown（键名、键码、`isComposing`），用来确认按键确实是在组字状态下送达的，不是空过。

## 验了什么

| 位置 | 组字中的按键 | 修复后 | 修复前 |
|---|---|---|---|
| 全局搜索 | 下、下、上 | 选中项不动 | 选中项移到第 2 条 |
| 全局搜索 | 回车 | 不打开结果，仍停在 `/` | 跳到 `/series/2` |
| 全局搜索 | Esc（随后取消组字） | 搜索弹窗仍开着 | 弹窗被关掉 |
| 批量编辑：添加标签 | 回车、逗号 | 不生成标签，输入框里是上屏后的「热血」 | 生成了「re」「热xue」两个标签 |
| 批量编辑：同一弹窗的出版社框 | Esc（随后取消组字） | 弹窗仍开着 | 弹窗被关掉 |
| 批量编辑：添加标签 | Safari 顺序的回车（键码 229，`isComposing` 为 false） | 不生成标签 | 第一项失败后弹窗已关，本项没跑到 |
| 任务中心搜索框 | 回车 | 不发 `/api/system/tasks/summary` 请求 | 用 `q=sao'miao` 查了两次 |

不组字时，行为与修复前一致：

- 全局搜索：下键移动选中项，回车打开 `/series/2`。
- 批量编辑：回车、逗号都能添加标签，Esc 关闭弹窗。
- 任务中心：回车用 `q=扫描` 查询一次。

日志页的搜索框没有在浏览器里验：

- 生产路由里，`/logs` 会重定向到 `/ops?tab=logs`，那里的日志页是嵌入的（`embedded`），不渲染自己的搜索框。
- 这个框只在组件测试里验（`searchOnDemand.test.tsx`）。
- 浏览器里改验写法相同、真实可达的任务中心搜索框。

## 验收中发现的浏览器行为（不在本票范围，与修复无关）

- 标签列表是放在 `<datalist>` 里的候选项。如果它在组字过程中才加载完，Chrome 会悄悄结束组字，而且不派发 `compositionend`。
  - 这时脚本发出的普通键码回车，到达页面时 `isComposing` 为 false，页面无法把它和普通回车区分开。
  - 每次都开新浏览器复现（`scripts-02/repro-chip.mjs`）：不等候选项加载、发普通键码回车，4 次里有 2 次生成了「re」标签；等候选项加载完再组字，4 次里 0 次。
  - 改发键码 229 的回车：6 次里有 3 次同样出现「`isComposing` 为 false」，但全都没有生成标签（`scripts-02/repro-229.out`）。真实输入法吃掉的按键报的就是 229，所以修复在这种情况下照样成立。
  - 正式脚本因此等候选项加载完再组字，并在脚本里注明了原因。
- 焦点在批量编辑的标签框上时，Chrome 自己的 `<datalist>` 下拉框有时会先吃掉第一次 Esc，页面收不到这次 keydown。这是修复前就有的原生行为。
  - 因此弹窗的 Esc 检查改在同一弹窗的出版社框里做，并要求页面确实收到了这次 Esc 的 keydown。

## 没验的

- WebKit / Safari：本票不要求 WebKit 补验。Safari 的输入法路径（先 `compositionend`、后键码 229 的回车）由两部分覆盖：
  - 组件测试里 `keyCode: 229` 的分支；
  - 上面 Chrome 里模拟的 Safari 顺序。
- 没有 Apple 设备，没有用真实输入法验。
