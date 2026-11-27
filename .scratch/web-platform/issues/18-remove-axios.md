# 18: 移除 axios

**What to build:** 前端不再依赖 axios，首屏少一个 HTTP 库；所有请求都直接走 `fetch`，行为和迁移前一致。

**Blocked by:** 12、13、14、15、16、17（各区域迁移）

**Status:** ready-for-agent

- [ ] 全代码库不再引用 axios。删除 `axios` 依赖、共享实例模块、`installApiAuth`，以及应用启动时调用它的那一处。`setCsrfToken` 和 `getCsrfToken` 保留。
- [ ] 删掉 11 里为过渡期兼容 axios 错误而加的分支。
- [ ] 删掉旧的共享实例测试和鉴权拦截器测试，它们已经被 11 的单测取代。
- [ ] 重新生成第三方许可清单，许可检查通过。
- [ ] 构建后对比首屏 vendor chunk 的体积变化，写进本目录的验收记录。
- [ ] `scripts/check.sh --full` 通过：这是交付这批票之前的那一档检查。
