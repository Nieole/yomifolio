# 18 验收：移除 axios 后的首屏体积

结论：首屏 vendor chunk 比本票改动前小 57.61 kB（gzip 小 21.44 kB），比这批改动开始前的 `main` 小 73.33 kB（gzip 小 26.16 kB）。构建产物在无头 Chrome 里正常加载。

## 怎么量的

- 三份构建都用 `vite build`（Vite 8.3.8、rolldown 1.2.19），数字取它输出表里每个文件的原始大小和 `gzip:` 一列，单位 kB。三份用同一个 `vite.config.ts`（chunk 拆分规则相同）。
- 「首屏 vendor chunk」指 `vendor-*.js`：`manualChunks` 把 React 核心、关系图谱、Comimi、Virtuoso 以外的所有第三方代码都放在这里，axios 原来也在这里。
- 「首屏 JS 合计」指 `dist/index.html` 里入口 `<script>` 加上全部 `modulepreload` 的 JS 文件。
- 各份构建：
  - `main`：`d6e785b3`，用 `git archive main web docs` 导出到草稿目录，`node_modules` 链到主仓库 `web/node_modules`。构建前用 `npm ls --depth=0` 确认它和 `main` 的锁文件一致。
  - 集成分支 tip（本票改动前）：`46847fba`，同样导出，`node_modules` 用本票工作树卸载 axios 之前的那份，和 tip 的锁文件一致。
  - 本票分支：`wp/18-remove-axios`，卸载 axios 后在工作树里直接 `npm run build`，这一份已经合进了上面那个 tip。
- 构建日志在草稿目录 `/tmp/claude-1000/-home-alex-workboox-yomifolio/1d755b41-8337-489e-a910-f9608aa42d31/scratchpad/wp18-size/` 下：`main-build.txt`、`tip-build.txt`、`wp18-build.txt`。

## vendor chunk

| 构建 | 原始 | gzip |
|---|---|---|
| `main`（`d6e785b3`） | 150.08 kB | 52.23 kB |
| 集成分支 tip（`46847fba`） | 134.36 kB | 47.51 kB |
| 本票分支 | 76.75 kB | 26.07 kB |

- **本票改动前后**（tip → 本票）：−57.61 kB，gzip −21.44 kB。这一份全部来自 axios 和它带进来的依赖。
- **这批改动整体前后**（`main` → 本票）：−73.33 kB，gzip −26.16 kB。比上一行多出的 15.72 kB（gzip 4.72 kB）出在 `main` → tip 之间：两者的依赖只差 tip 之前那几张票去掉的 `date-fns` 一项，这部分主要是它。

## 首屏 JS 合计

| 构建 | 原始 | gzip |
|---|---|---|
| `main` | 665.33 kB | 198.37 kB |
| 集成分支 tip | 655.17 kB | 195.55 kB |
| 本票分支 | 596.47 kB | 173.67 kB |

- tip → 本票：−58.70 kB，gzip −21.88 kB。比 vendor 那一项多出的 1.09 kB 主要来自 `LocaleProvider`（−0.66 kB，不再写 axios 的默认请求头）和 `AuthProvider`（−0.29 kB，不再挂 axios 的响应拦截器）两个 chunk。
- `main` → 本票：−68.86 kB，gzip −24.70 kB。入口 `index-*.js` 从 76.86 kB 涨到 79.66 kB（gzip 21.37 → 22.23 kB），`LocaleProvider` 从 7.10 kB 涨到 8.17 kB：这是 12–17 在各调用处直接写 `fetch`、以及 `api/http` 小工具函数带来的应用代码，抵掉了一部分省下的体积。
- `react-core`（206.74 kB）和 `comimi`（211.37 kB）三份完全相同。

## 构建产物能正常加载

- 用共享笔记里的 `browser/serve.mjs` 伺服本票分支的 `web/dist`（端口 4118，默认桩），再用 `browser/open.mjs` 在无头 Chrome 150 里打开 `/library/1`，等 3 秒。
- 结果：资料库页正常渲染出 40 个系列；没有 console 输出，也没有未捕获异常；服务日志里没有 `MISS`。
- 输出和截图在笔记目录的 `screens/18/` 下：`open-library.out`、`serve.log`、`library-desktop.png`。

## 全量门禁（`scripts/check.sh --full`）

### 2026-11-28，评审修复之后

- 分支 `wp/review-fixes`，提交 `dac17cca`（基于集成分支 tip `fd752ee9`，含 18 张票与评审修复）。
- 结果：`CHECK DONE exit=0`。

| 步骤 | 结果 | 用时 |
|---|---|---|
| frontend（`npm ls`、lint、test、build） | ok | 94s |
| gofmt | ok | 1s |
| vet | ok | 12s |
| golangci-lint | ok | 23s |
| sqlc 生成物漂移 | ok | 8s |
| tsgen 生成物漂移 | ok | 2s |
| doc-style | ok | 15s |
| license | ok | 0s |
| scripts-test | ok | 6s |
| go-test | ok | 200s |
| race | ok | 1661s |
| cgo-build | ok | 5s |
| govulncheck | ok | 31s |
| actionlint | ok | 5s |

### 票 18 实现时

- 分支 `wp/18-remove-axios`，在合进 `38ce401b` 之前跑过一次。
- 结果：`CHECK DONE exit=0`，race 用了 1671s。
