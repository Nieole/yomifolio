# 票 01 验收：兼容下限落地

对应票 01 的第三项「产物在无头 Chrome 里能正常打开资料库首页」，属 spec 第 4 层「构建产物能正常加载」。WebKit 补验不在本票范围（spec 第 4 层的 WebKit 只补验 dialog 与 `dvh`）。

结论：**通过**。

## 被测产物

- 提交：`wp/01-browser-support-floor` 上 `chore(web): pin build.target to the browser support floor`。
- 构建：`web` 下 `npm run build`。Vite 8.3.8 解析出的 `build.target` 与 `build.cssTarget` 均为 `chrome111, edge111, firefox128, safari16.4, ios16.4`；改动前解析出的是 Vite 默认值，Firefox 一项为 `firefox114`。
- 改动前后各构建一次比对：两份产物的文件名（含内容哈希）完全一致，总字节数相同。今天的语法与 CSS 降级由 Chrome 111 和 Safari 16.4 决定，Firefox 抬到 128 不改变输出。
- 服务：用这份 `web/dist` 编译的 `cmd/server`，配置只设 `server.host: 127.0.0.1`、端口、`database.path`、`cache.dir`，数据目录是一次性的临时目录。经 `POST /api/auth/setup` 建管理员，`POST /api/libraries` 建一个含 1 个系列、2 本 cbz 的资料库，等初次扫描完成。

## 浏览器与参数

Google Chrome 150.0.7871.114，无头，经 DevTools 协议驱动（Node 26 自带的 `WebSocket`，不装 puppeteer）。参数取自本机回环地址必需的那组：

```
--headless=new --disable-gpu --no-proxy-server --disable-background-networking
--disable-component-update --disable-client-side-phishing-detection --disable-default-apps
--disable-sync --metrics-recording-only --no-first-run --no-pings --disable-domain-reliability
--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,LocalNetworkAccessChecks,HttpsUpgrades
--password-store=basic --use-mock-keychain --window-size=1280,900
```

Chrome 的 `TMPDIR` 不能指向过长的路径：它在那里建 `SingletonSocket`，路径超长会直接 abort。

## 验了什么

1. 打开 `/`：登录页渲染，标题 `Yomifolio`。
2. 在真实登录表单里输入用户名、密码并提交：进入仪表盘，统计卡片显示 1 个系列、2 本书。
3. 打开资料库首页 `/library/1`：「Browse series」列表显示 `Sample Series` 卡片，封面图已加载；入口脚本是本次构建的 `index-rMu2BN9J.js`。
4. 全程收集：未捕获异常 0 条，console 的 error 与 warning 0 条，失败请求 0 个，HTTP 4xx/5xx 0 个（共 59 个响应）。

## 材料位置

仓库外的会话笔记目录 `web-platform-notes/`：

- 脚本：`browser/wp01-cdp-acceptance.mjs`（一次性）；
- 截图与原始报告：`screens/01/`（`01-login.png`、`02-dashboard.png`、`03-library-home.png`、`cdp-report.json`）。
