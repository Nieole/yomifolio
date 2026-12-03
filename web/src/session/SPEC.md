---
id: mm-session
type: submodule-design
status: active
title: 浏览器会话推送与刷新协调
parent: mm-web
---

## 责任与契约

一个身份/角色作用域内建立一条 `/api/events` SSE 连接，解码推送、跟踪投递链并广播刷新水位、运行帧和恢复通知。身份或角色改变时，通过 keyed 实例释放旧连接、监听集合和投影；不触碰设备偏好或离线数据归属。

刷新帧 `refresh:{json}` 按载荷里的区域、库与系列作用域推进命中的水位，不带作用域即全量失效；管理员的运行推送才进入运行订阅。重连时所有用户全量失效藏书查询，管理员另收运行恢复；投递链缺口同样通知消费者补拉，不能从序号数字是否连续推断是否漏帧。帧名与载荷取生成类型（`ServerEventName`、`Refresh`）。功能消费者使用 `useSessionRunPush`、`useSessionRecovery`，不再解析 SSE 或另开连接。

一次改动命中谁只由 `refreshHits` 回答，推送帧与本地失效走同一条规则。改动宣告区域（缺省 catalog），目录改动还可以带资料库或系列；不带改动即全量失效，命中一切。**任何目录改动都命中所有目录类区域**（catalog 之外的 collections、organize、stats、reading-lists），reviews 除外；在 catalog 区域里，带资料库或系列的目录改动只命中同一资料库、同一系列与不收窄的作用域，不带的命中所有 catalog 作用域。不涉及目录的改动只命中同名区域。所以区域只对不涉及目录的改动有意义：写的失效声明只需说明是否目录改动、带哪个资料库或系列、是否动了 reviews。

## 边界

这里只提供连接和水位，不缓存目录查询、不持有页面筛选草稿、不决定任务列表展示。`useLibraryRefresh` 根据区域、库或系列选择水位；消费者可以声明几个作用域，任一命中即算命中，一次失效命中几个也只推进一次（仪表盘的待审核横幅同时跟随 stats 与 reviews）。功能写入成功后在本标签页立即失效：写经取数原语的写动词声明刷新范围，提交即广播；不是由写引起的失效（推送、传输结束）直接调 `useLibraryInvalidation`。反复订阅的作用域取 `refreshScopes` 的具名常量；服务端推送另外通知其他标签页、其他用户与后台改动，重复的重取由取数原语的最新者胜兜住。失效发出不等于查询已成功恢复。功能消费者经取数原语 `useLatestRequest`（mm-adr-0020）声明刷新作用域并发起恢复请求，竞态（最新者胜、挂载与本会话的有效期、中止、超时与打断的归类）与刷新订阅由原语持有，错误如何提示仍归消费者。

兄弟功能间不通过会话对象共享任意可变结果。作用域外的全屏路由不为获取一个无关水位而强行接入全站连接。

核对入口：`ApplicationSessionProvider`、`refreshHits`（含 `parseRefresh`、`refreshScopeKey`）、`refreshScopes`、`useEventStream`、`useLatestRequest`、`refreshHits.test.ts`、`ApplicationSession.test.tsx`、`catalogConsumers.*.test.tsx`、`useLatestRequest.test.tsx`。
