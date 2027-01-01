---
id: mm-organize
type: module-design
status: active
title: 藏书编排与生成建议裁决
parent: mm-architecture
references: [mm-adr-0012]
---

## 责任与契约

拥有合集成员、智能书架条件、系列关系与推导作品群，以及有序阅读列表。人工成员、过滤推导成员和关系连通分量是不同规则，不提供一个任意改写全部对象的通用成员接口。

私人阅读清单仅所属账号可读写，公共清单由管理员维护。写事务核验清单归属，OPDS 和 Mihon 仅提供公共清单。阅读列表独立于合集，保存系列成员顺序、备注并投影当前用户的继续阅读；排序请求以列表内条目标识操作，须完整验证后写入，不能借外部条目重排别的列表。

关系变动后的作品群重建属于该用例，不由页面拼接 SQL 维护。

作品群重建责任以持久 desired/applied 版本记录，不依赖后台通知是否送达；关系及相关系列事实变更与待重建标记同事务提交。失败保留上次成功投影及可观察的陈旧／失败状态、错误和重试时间，重启后仍须恢复未完成责任。重建在一致事务中更新投影及完成版本，失败整体回滚，旧版本完成或失败不得覆盖较新的责任。应用层负责重试轮询与生命周期。

作品群按连通分量最小系列 ID 作为自然键 upsert，键不变则保留合集 ID；合并或拆分导致最小 ID 改变时不承诺原身份。成员以差集更新，保留未变成员的加入时间，不得整体删除重建投影来刷新身份或加入时间。

## 边界

公开服务持有校验与事务，授权和协议错误映射留给适配器。后台运行策略、调度与服务生命周期归应用层，本包不拥有 HTTP。与兄弟模块的实际依赖归 `mm-architecture`。

核对入口：`ReadingLists`、`Relations`、`franchiseRebuilder`、`collections_test.go`、`smart_collections_test.go`、`reading_lists_test.go`、`franchise_repair_test.go` 与 `franchise_facts_test.go`。
