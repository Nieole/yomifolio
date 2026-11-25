---
id: mm-adr-0016
type: architecture-design
status: draft
title: MCP 委托授权不等于逐次人工确认
parent: mm-architecture
references: [mm-domain-language, mm-adr-0017]
---

# MCP 委托授权不等于逐次人工确认

> **部分 deprecated**：内部模型额度委托（本文第一段关于额度声明的部分）已随 `internal_llm` 能力与模型工具下线而失效，由 [ADR 0017](0017-series-identification-is-a-durable-conclusion.md) 取代——识别由 agent 裁决、服务端不调用 LLM。清理自主权与服务端强制的边界（第二段及第一段关于清理的部分）继续有效。

MCP 将本次内部 LLM 调用额度的用户指令转述委托给 agent：服务端累计并限制已声明额度，但不将该声明视为独立核验过的用户批准；持有独立清理权限的 agent 也可自主清理授权范围内的撤销数据，不要求每批人工确认。选择这种委托以减少按需整理的交互负担，代价是无法以服务端额度计数证明用户真实授权，也不能保证清理后的变更仍可撤销；未采用逐次受信任审批流程。

凭据的资料库与能力限制、当前用户权限及字段保护仍由服务端强制执行，不能由 agent 的声明扩大。清理不删除最小审计摘要，不删除当前使用的图片或藏书文件；这项授权不允许 agent 修改自己的凭据权限。
