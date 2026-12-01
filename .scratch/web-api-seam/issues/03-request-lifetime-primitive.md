# 03: 取数生命周期原语，系列上下文第一个接入

**What to build:** 快速切换系列时，旧系列的书不再闪现在新系列的页面上。切换账号后，上一个账号的迟到响应不会弹 toast，也不会写进离线数据。

在现有 `useLatestRequest`（hooks 目录那个）的基础上，深化出唯一的取数生命周期原语，并让系列上下文的取数第一个接入。原语只管生命周期，不包装 `fetch`、不改响应形状、不缓存结果（mm-adr-0020）。

上下文见本目录 `spec.md`「取数生命周期原语」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 原语提供：
  - **最新者胜**：只有最近一次 load 的结果能落地。
  - **有效期**：本次挂载且本次应用会话同时成立，永远开启，没有关闭选项。失效后，迟到的结果与副作用（toast、离线写入、失效广播）一律不执行。
  - **真正中止**：交给 load 一个 signal，被新请求取代、组件卸载、会话结束、超时（`REQUEST_TIMEOUT_MS`）都会中止它。合并多个原因要手工实现，因为 `AbortSignal.any` 高于 mm-adr-0018 的兼容下限。
  - **归类**：超时按失败处理，交给调用方提示；被新输入打断静默放弃。
  - **刷新订阅**：消费者声明刷新作用域（区域、资料库、系列），匹配的水位推进时原语重跑 load，不匹配的不重跑。消费者不再把水位数字放进 effect 依赖。
- [ ] 调用处照旧直接写 `fetch(url, { signal, headers })`。
- [ ] 原语有自己的测试（`renderHook` 加 `fetchStub`），逐条覆盖上面的行为：最新者胜；卸载后、会话结束后的迟到结果与副作用都被拦下；signal 被中止的四种原因；超时与打断分开归类；匹配与不匹配的水位推进。
- [ ] `useSeriesContext` 改用原语：删掉 `latestRequestIDRef`，以及为水位加的 `exhaustive-deps` 豁免；订阅「系列 ID + catalog」。
- [ ] 现有的系列切换竞态测试照旧通过。
- [ ] 两个旧 hook 的其他使用方本票不动，会话版 `useLatestRequest` 暂时保留，由 24 删除。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
