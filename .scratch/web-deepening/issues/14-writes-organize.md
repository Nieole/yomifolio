# 14: 写迁移：编排家族

**What to build:** 合集、智能书架、阅读清单、整理、作品群修复与待人工识别卡片的写都经写动词与发请求 module；离页或切换之后，不会再有迟到的写入或提示。

上下文见本目录 `spec.md`「取数原语：写与结局」「发请求 module」。

**Blocked by:** 10, 11

**Status:** ready-for-agent

- [ ] 合集页 6 处、阅读清单 2 处原本不守卫的写纳入守卫；阅读清单与待人工卡片各自的本地写 helper 改用写动词。
- [ ] 识别决定遇到「系列已在别处变化」时仍重读该系列，行为不变。
- [ ] 测试：切换合集或清单后，迟到的写不改动新视图，也不弹提示。
- [ ] 门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。
