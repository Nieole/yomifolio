# 05: 刷新命中规则成为一个纯 module

**What to build:** 「一次改动命中哪些消费者」在一处回答：目录改动命中所有目录类区域（reviews 除外），区域只对不涉及目录的改动有意义。命中结果不变。

上下文见本目录 `spec.md`「刷新命中」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 纯函数：给定一次库改动与一个刷新作用域，回答是否命中；给定作用域算出水位键；刷新帧解析并入同一个 module。
- [ ] 会话 provider 只调用它，不再自己分别编码写侧键与读侧键。
- [ ] 表驱动测试覆盖「改动 × 作用域」矩阵：全量、目录（带与不带资料库或系列）、reviews、只涉及区域的改动，以及订阅多个作用域时一次推进只命中一次。
- [ ] 区域组常量去掉被目录规则覆盖、不影响命中的项，调用处随之简化；测试证明命中结果不变。
- [ ] 会话规格写进目录命中规则。
- [ ] provider 层保留一条接线测试。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
