# 02: tsgen 自动带出被引用类型、可空映射与字面量联合

**What to build:** 后面的票要让 tsgen 从路由表取目标，还要生成拒绝码、刷新区域、事件名这几种联合类型。本票先把生成器准备好，同时修正一处现有偏差：不带 `omitempty` 的指针字段实际会发出 `null`，现在却生成 `?: T`。

维护者能看到的变化：
- 只需列出顶层类型，被引用的具名结构体自动带出；
- 两个包里的同名类型直接报错，不再悄悄撞名；
- 生成的类型能区分「可能缺席」和「可能为 `null`」。

上下文见本目录 `spec.md`「tsgen」与「读视图与字段约定」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] 被目标引用的具名结构体自动纳入生成，`targets` 里只为「被引用」才列出的条目删除，生成结果不变。
- [ ] 不同包出现同名类型时，tsgen 以非零码退出，并打印两个包路径。
- [ ] 指针字段的映射改为：
  - 不带 `omitempty`：生成 `field: T | null`；
  - 带 `omitempty`：生成 `field?: T`。

  `enrichment.State` 的特例删除。
- [ ] 具名字符串类型连同它的取值清单登记后，生成字符串字面量联合。取值清单在 Go 侧只写一处，常量与清单不能各写一份。
- [ ] 重新生成 `generated.ts`；前端引用处凡因 `?:` 改为 `| null` 而报错的，按新类型修正，行为不变。
- [ ] 为上面四种行为加测试：对给定的 Go 类型断言生成的 TS 文本。
- [ ] CI 与 `scripts/check.sh` 的 tsgen 漂移检查照旧通过。
- [ ] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
