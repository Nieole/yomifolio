---
id: mm-reading
type: module-design
status: active
title: 阅读事实与用户投影
parent: mm-architecture
references: [mm-adr-0010]
---

## 责任与契约

保存显式用户的阅读位置、读态、活动、时长和书签，并构造用户相关的藏书与继续阅读投影。协议适配不能分别实现一套位置规则。`Subject` 零值无效；用户查询只读取该用户事实，缺失时不回退全局进度，只有显式 `AnonymousSubject` 使用兼容全局状态。

首页 `Continuations` 按读者最近阅读系列的时间排序。在读时恢复原书，完成后按系列书序选择后续第一本未完成的书，没有目标就跳过该系列。历史与协议使用的 `RecentBooks` 保留已读书。

已读标记表示完成，不证明绝对页码已知；只有已读标记而无位置时可以呈现 page 0，不得推造第一页或末页。

`RecordPosition` 区分客户端事实时间与可信接收时间，拒绝二者同时出现；位置按书页数约束，通过持久事实标识及时间顺序拒绝重放或陈旧写入。位置成功与兼容活动投影失败分开返回，不因附带统计失败伪称位置没有提交。

`GetPosition` 按显式读者读取权威位置，区分未有事实、当前位置与已清除的位置证据。`RecordPosition` 返回同一事务内的快照和重复／陈旧裁决，包含实际胜出的事实 ID 与精确发生时间；幂等重试不得把早先提交页码当成当前胜者。快照不是对后续并发状态不变的承诺。

批量标记先检查输入上限，再分批原子提交，返回已经提交的书标识和后续失败，不能承诺整次请求跨批回滚。清除读态保留抵御旧事实重放的持久证据。发生有效提交后使相应读缓存失效。

## 边界

服务接收已授权身份和语义输入，不解析 HTTP，不选择后台运行策略。持久化通过本包持有的 Store/查询端口完成；投影不修改合集成员或系列元数据。调用方不能绕过本包直接写用户位置来取得不同协议语义。

核对入口：`RecordPosition`、`MarkBooks`、`MarkSeries`、`Queries`、`position_test.go`、`mark_test.go`、`sync_test.go`、`time_test.go`、`subject_commands_test.go`、`book_view_test.go` 与 `state.go`。
