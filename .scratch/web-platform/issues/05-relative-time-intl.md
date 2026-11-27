# 05: 相对时间改用 Intl，移除 date-fns

**What to build:** 任务中心的相对时间按当前语言自然显示，比如「2小时前」「昨天」「现在」「3分钟后」。首屏少下载一份日期库和它的语言数据。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `formatRelativeTime` 的签名不变：空值仍显示「无」，无法解析的值仍原样显示。内部改用 `Intl.RelativeTimeFormat(locale, { numeric: 'auto' })`，格式化器按语言缓存。
- [ ] 单位按 spec 的阈值表选择，过去和未来对称处理：

  | 时间差 | 显示 |
  |---|---|
  | 小于 45 秒 | 现在 |
  | 小于 45 分钟 | 按分钟 |
  | 小于 22 小时 | 按小时 |
  | 小于 26 天 | 按天 |
  | 小于 11 个月 | 按月 |
  | 其余 | 按年 |

  每月按 30.44 天、每年按 365.25 天折算，四舍五入。
- [ ] 组件测试用假时钟，覆盖每个阈值两侧、「现在」、未来时间、中英两种语言、空值和无法解析的值。
- [ ] 移除 `date-fns` 依赖，用现有的许可清单脚本重新生成第三方许可清单，许可检查通过。
- [ ] CHANGELOG 记一条：相对时间的文案变了，例如「大约 2 小时前」变成「2小时前」。
- [ ] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。
