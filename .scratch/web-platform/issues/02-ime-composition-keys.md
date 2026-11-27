# 02: 拼音组字期间不响应按键

**What to build:** 用拼音输入时，按回车选词，以及按逗号、方向键、Esc，都交给输入法处理。具体是：

- 不会把半截拼音加成标签，也不会拿它去搜索或重命名；
- 不会挪动全局搜索的选中项；
- 不会关掉所在的弹窗，也不会退出编辑状态。

不用输入法时，行为和现在一样。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 新增共享函数 `isImeComposing(event)`：原生事件的 `isComposing` 为真，或 `keyCode === 229` 时，返回真。
- [ ] 下面这些自定义按键处理器在组字中直接返回，不执行动作，也不调用 `preventDefault`：
  - 系列元数据编辑弹窗：标签输入、作者输入；
  - 标签设置页的重命名：回车、Esc；
  - 系列刮削搜索弹窗的搜索框；
  - 批量编辑系列的标签输入：回车、逗号；
  - 全局搜索：回车、上下键、Esc；
  - 任务中心的搜索框和作用域 ID 框；
  - 日志页搜索框；
  - 资料库跳页框。
- [ ] 共享弹窗外壳在组字期间不响应 Esc。本票在现有实现上做，09 改成原生 dialog 时沿用。
- [ ] 组件测试覆盖两类输入：标签输入（回车、逗号）和搜索框（回车、上下键、Esc）。分别带上 `isComposing: true` 和 `keyCode: 229` 派发按键，断言没有提交、选中项没动、弹窗没关；不组字时行为照旧。
- [ ] 用无头 Chrome 的 `Input.imeSetComposition` 验证：组字中按回车既不添加标签，也不触发搜索。验收记录写在本目录。
- [ ] CHANGELOG 记一条：拼音输入时按回车不再误提交。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
