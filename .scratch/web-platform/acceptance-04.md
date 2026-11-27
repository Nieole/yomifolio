# 票 04 验收记录：手机视口

票 04（动态视口单位与恢复缩放）按 spec 第 4 层做的真浏览器验收。Chrome 全部通过；WebKit 未验，见文末。

## 环境

- 浏览器：Google Chrome 150.0.7871.114，`--headless=new`，带这台机器访问回环地址所需的那组参数（见记忆 `headless-chrome-loopback`），经 DevTools 协议驱动（Node 26 自带 `WebSocket`，不装 puppeteer）。
- 手机模拟：Pixel 7，`Emulation.setDeviceMetricsOverride` 412×915、DPR 2.625、`mobile: true`；`Emulation.setTouchEmulationEnabled` 5 个触点；Android Chrome 的 UA。
- 被测产物：本分支 `npm run build` 的 `web/dist`。对照组：主仓库检出里现成的 `web/dist`（改动前，viewport meta 仍带 `user-scalable=no`，样式里仍是 `100vh`）。
- 服务：一个 Node 静态服务托管 `dist`（SPA 回退）并给出接口桩：登录态（可切到未登录）、资料库列表、仪表盘统计、20 条最近阅读、10 条推荐、关系图谱的 8 条关系，事件流保持打开。不起 Go 服务。
- 脚本、截图与 JSON 报告都在仓库外的笔记目录 `/tmp/claude-1000/-home-alex-workboox-yomifolio/1d755b41-8337-489e-a910-f9608aa42d31/scratchpad/web-platform-notes/`：
  - `scripts-04/serve.mjs`：静态服务与接口桩；
  - `scripts-04/check-mobile.mjs`：跑下面四项检查，每项截图并写 `<label>-report.json`；
  - `screens/04/`：`baseline-*`、`after-*`、`baseline-toolbar-*`、`after-toolbar-*` 四组截图与报告。

## 两种跑法

无头模拟没有会收起的地址栏，`vh` 与 `dvh` 恒等，所以普通模拟下改动前的布局同样不出问题，复现不了票里说的遮挡。为此另加一种「工具栏模型」：

- **普通模拟**：可见高度 915。
- **工具栏模型**：可见高度 859，页面加载后把所有样式表里的 `100vh` 改写成 `calc(100vh + 56px)`，模拟真机地址栏显示时 `vh`（大视口）比可见区域高出 56px；`dvh` 由浏览器按当前可见高度计算，不改写。改动前的构建改写了 5 处声明，本分支的构建为 0 处，即样式里已没有 `100vh`。

## 检查项与结果

| 检查 | 对照组·普通 | 本分支·普通 | 对照组·工具栏模型 | 本分支·工具栏模型 |
|---|---|---|---|---|
| 主布局：内层容器滚到底，最后一项（推荐区最后一张卡片）完整可见 | 是 | 是 | **否**：底边 898，可见区只到 859 | 是：底边 842 |
| 主布局：页面没有外层滚动（`scrollingElement.scrollHeight` 不超过可见高度） | 是 | 是 | **否**：915 对 859，两层滚动 | 是：859 对 859 |
| 关系图谱：缩放按钮与小地图都在可见区域内，且 `elementFromPoint` 命中它们 | 是 | 是 | **否**：底边 900，页面高 915 | 是：底边 844 |
| 登录页：表单卡片的中线落在可见区域中线上 | 是 | 是 | **否**：偏下 28px | 是：偏差 0 |
| 页面允许缩放：两指张开（`Input.dispatchTouchEvent`）后 `visualViewport.scale` | 1（禁止缩放） | **5** | 1 | **5** |

- 主布局测的是仪表盘：顶栏高度仍是 73px，主内容区仍在内部容器里滚动。推荐区要滚进视野才加载，脚本反复滚到底，直到内容高度不再变化再测。
- 缩放另用 `Input.synthesizePinchGesture`（`gestureSourceType: default`）交叉验过：本分支 1 → 2，对照组保持 1。
- 四组运行都没有页面异常或 `console.error`。

## 没有验的

- **未经 WebKit 验证**：Playwright 的 Linux WebKit（v2388，只下载到笔记目录下的 `pw-cache`，没写进 `package.json`）启动不了，`browserType.launch` 报 Host system is missing dependencies，要求装系统库 `libevent-2.1-7t64`、`libgstreamer-plugins-bad1.0-0`、`libavif16`。收到「这三个库已装好」的通知后又试了一次（2026-11-27 04:07），结果相同：`dpkg -l` 里三个包都不在，`ldconfig -p` 也找不到 `libevent-2.1.so.7`、`libgstcodecparsers-1.0.so.0`、`libavif.so.16`。按 spec 的规则没有自己装，也没有绕开。验收脚本 `scripts-04/webkit-check.mjs`（iPhone 13 模拟，跑与 Chrome 相同的布局、图谱、登录页三项，含工具栏模型）已经写好，库装上后直接跑：
  `PLAYWRIGHT_BROWSERS_PATH=<笔记目录>/pw-cache node <笔记目录>/scripts-04/webkit-check.mjs http://127.0.0.1:<端口> <笔记目录>/screens/04/webkit after [56]`。
  WebKit 里的双指缩放没法用 Playwright 驱动；iOS Safari 本来就不理会 `user-scalable=no`，这一项以 Chrome 的结果为准。
- **真机**：没有 Android / iOS 设备。真机地址栏收起、展开时 `dvh` 的跟随行为由浏览器保证，上面的工具栏模型只验证了布局确实跟着 `dvh` 走。
- **webtoon 缩放**：没有单独起阅读器测。viewport meta 对全站生效，webtoon 阅读器没有设 `touch-action`，也没有阻止触摸默认行为的监听；翻页阅读器的 `touch-none` 没动。
