# 挂账清单 · mcp-identification

跑票过程中冒出的**非阻塞岔口**。流程不为它们停；由用户挑时机逐条处理（走 `/settle`）。
它不是[产品缺口清单](../GAPS.md)——那份装产品缺口、永不清空；这份装实现期的岔口、一批批清空。

## 一条条目要过三关

1. **另一条路站得住。** 写得出替代方案，且不是稻草人。只有一条路可走就不是岔口，那属于提交信息。
2. **翻案不出这张票。** 用户日后改选另一边，代价是一次编辑，不是拆掉已落地的活。翻案要伸出这张票——那是**停线**，不是条目。
3. **你能推荐一个。** 走过一遍才有的上下文，交出去时要带着结论。

## 停线只有三种

1. 照做会写下错的产物，且撤销要伸出这张票（典型：票的指令与上游仍然生效的决定相抵触）。
2. 动作不可逆，且不止一个方向站得住（典型：删或改一个被到处引用的标识、字段、文件）。
3. 前提不存在，票根本走不下去（典型：「在 X 上建 Y」而没有 X）。

其余全部：记一条、走最站得住的那条路、继续。**票里的数与你量到的对不上、验收条读着含糊、
票没预料到的第三种情形、顺路撞见的无关缺陷**——都属于这一类。

## 编号

本文件一条序列，`D<n>`。并行派工时由工头按票**分块**预留，谁都不用问号。
条目标题自带来处（`票 NN`），因为 id 里不带票号。

## 一条条目长什么样

```markdown
## D<n> · 票 NN · <一句话：岔口是什么>

- **问：** 岔在哪里，为什么票答不了。带上可跳转的位置（路径 + 符号名）。
- **已做：** 走了哪条路。**必填**——合并抽检看的就是这一格。
- **选项：** A …（推荐，因为…）｜ B …
- **不处理会怎样：** 不裁定的话，留在代码里的是什么。
- **归谁裁：** 用户 / 票 NN / 下一次结算
- **状态：** open
```

## Open

<!-- 往下追加，不重排、不删除 -->

## D21 · 票 03 · 历史提案里哪些能成为识别结论、条目标识取什么

- **问：** 存量推导要把已应用 / 驳回的提案转成「来源 × 条目」，但 `metadata_reviews` 里还有 LLM 提供者的提案，且条目只靠 `source_id`（多为 Bangumi）或 `source_url` 标识。见 `internal/application/identification/history.go` 的 `DeriveHistory`。
- **已做：** 只收五个元数据来源（provider 名小写去空格后为 bangumi/anilist/mangadex/myanimelist/comicvine）；条目标识取 `source_id>0` 的十进制，否则取 `source_url`；两者皆空的提案跳过；同系列同来源多条已应用时取最近一条。LLM 提案不产生结论。
- **选项：** A 如上（推荐，因为 LLM 不是来源，识别只回答「是哪个来源的哪个条目」）｜ B LLM 提案也按其 `source_url` 记成结论。
- **不处理会怎样：** 历史上只经 LLM 应用的系列在升级后仍是未处理，会重新进入识别流程（补充只填空值，不丢内容）。
- **归谁裁：** 用户
- **裁定：** A（只收五个元数据来源），用户，2026-11-25。
- **状态：** settled（已按 A 落地于票 03）

## D41 · 工头（抽检票 03） · 升级之后经旧审核页应用 / 驳回的提案，不进识别结论与排除候选

- **问：** 票 03 的 `DeriveHistory`（`internal/application/identification/history.go`）按 spec「升级时一次性从历史推导」实现，带完成标记，只跑一次。但旧的元数据审核页仍在：升级之后，人在那里应用一条待审提案，不会记成人工确认的识别；驳回一条，也不会记成排除候选。用户故事 46「我否决过的条目不再被识别为该系列」不区分升级前后；spec 只写了升级时的推导，没写此后。
- **已做：** 未处理，03 照 spec 原样合并。
- **选项：** A 此后的提案裁决也写识别侧：应用 → 对应来源的人工确认识别；驳回 → 排除候选。放进票 07（它本来就要在提案模块里加「被识别取代」结案、在同一事务里重读待裁决状态），推荐，因为人的否决与确认不该因走了旧入口就失效 ｜ B 维持一次性推导，旧审核页的裁决与识别流程互不相通（应用后系列仍未处理，agent 会重新识别；补充只填空值，内容不丢，但驳回过的条目可能被 agent 选回来）｜ C 推导去掉完成标记，每次启动幂等重放（只能补「应用」「驳回」，补不了顺序与撤销语义，不推荐）。
- **不处理会怎样：** 积压的 700 多条提案里，升级后由人驳回的条目仍可能被 agent 识别回来。
- **归谁裁：** 用户
- **裁定：** A（此后的提案裁决同步写识别侧：应用 → 人工确认识别；驳回 → 排除候选），用户，2026-11-25。活随票 07 落地，07 合并时翻为 settled。
- **状态：** settled（落在票 07：`internal/database/schema_identification_triggers.sql` 的两个 `metadata_reviews` 触发器，见 D111）

## D11 · 票 02 · 非提案来源记录的撤销粒度是「来源 + 字段」，不是「本次操作」

- **问：** `seriesmeta.ForgetEnrichmentProvenance` 对非提案来源按 `series_id + field_name + evidence_kind + evidence_id` 删除；同一识别结论先后两次补充同一字段时，撤销较早那次会删掉较晚那次的记录。提案路径（`review_id`）本就是同一粒度。
- **已做：** 沿用提案路径的粒度；撤销还要求字段当前值等于原操作的 after 值，否则整笔冲突，实际很难触发。
- **选项：** A 保持（推荐：与提案路径一致，较晚那次覆盖同字段时较早操作的撤销本就会冲突）｜ B 来源记录加 operation_id 列，撤销按操作删。
- **不处理会怎样：** 极端顺序下可能多删一条最新来源记录，字段值不受影响。
- **归谁裁：** 票 07
- **裁定：** A（保持「来源 + 字段」粒度），票 07。识别补充的证据 id 是每条新结论自己的 rowid，同一字段被第二次识别重写（评分重算、链接并集）时来源记录换成新 id，撤销较早那次按旧 id 删不到新记录，不会误删；撤销还要求当前值等于原 after，重写过的字段先冲突。
- **状态：** settled

## D42 · 工头（抽检票 04、合并 02） · 两个并发用例在负载下偶发红，基线就有

- **问：** `TestAIGroupingConcurrentSingleAndBatchCreateEachIdentityOnce/batch`（`internal/organize/ai_grouping_test.go`）在机器负载高时偶发红：同一批身份并发建两次后，列表里只看到一条且 `SeriesCount` 与期望不符。票 04 在合并后的头上 `-count=20` 红 4 次；工头在与 main@81a8807f 相同的 organize/database 代码上 `-count=20` 红 1 次。本 effort 没有动过 `internal/organize`。另一处是 `internal/api` 的 `TestRestorationConsentExpiresWithRelevantFacts`：合并 02 后的门禁红在 `/root`、`/interval`（`409 relocation_plan_not_ready`）；工头在基线代码上 `-count=10` 红 2 次，每次红的子用例不同（`anomaly_disappears`、`formats`、`generation`、`root`……），异步复查与放行之间有时序假设。本 effort 没有动过迁移与恢复相关代码。
另有两处只在全量并行跑时出现（合并 14、04 后的门禁）：`internal/api` 的 `TestPausedTimeStaysOutOfTheRateDenominator/恢复之后照常在跑`（按墙钟算速率，负载下多走约 10 秒即越过 ±1 容差）、`internal/application/scanning` 的 `TestCoverRestartReplaysBackfillIndependentlyOfTrigger/resumed`（在不含任何扫描改动的票 05 分支上也红过）；两处单独 `-count=20/40` 全过。
- **已做：** 四处都记入基线红名单（只认这两个用例、且单独重跑通过），本 effort 不修。
- **选项：** A 另开票逐个查清是测试的时序假设还是真竞态（推荐，因为它们守的是并发不变量——「每个身份只建一次」「过期的同意不能放行恢复」——不能长期靠重跑放过）｜ B 维持现状，只在门禁里当旧红放过。
- **不处理会怎样：** 门禁在高负载机器上会间歇性红，每次都要人工判一遍旧红。
- **归谁裁：** 用户
- **状态：** open

## D61 · 票 14 · 待复核比对在扫描批次提交后同步执行，还是异步投递

- **问：** 「不阻塞扫描主流程」可读作「不进入库事务、出错不影响扫描」，也可读作「完全脱离扫描 goroutine」。见 `scanner.Scanner.SetArrivalCallback`、`identification.Service.ReviewArrival`。
- **已做：** 每批提交后在扫描 writer 里同步调用，比对只是每本新书一两条带索引的本地查询，出错只记日志；扫描结束时结论已落定，测试无需盲等。
- **选项：** A 维持同步（推荐，因为开销与一次批事务相比可忽略，且无需管理后台任务寿命）｜ B 投递到常驻队列异步比对（大库首扫有大量新书时彻底不占扫描时间，但要处理关停与丢失）。
- **不处理会怎样：** 新书很多的首扫每批多几条只读查询。
- **归谁裁：** 下一次结算
- **状态：** open

## D51 · 票 05 · 限速开关放在组装层的来源注入里，不放进 config

- **问：** 票要求「限速由服务端统一控制，测试配置可以关闭」，没说开关落在哪。spec 又说 `Options.Now` 是唯一新开的接缝。
- **已做：** 开关是 `api.ExternalSources.Unthrottled`（与来源替身同一处注入，生产组装从不设它）；间隔是 `identification.sourceInterval`（每来源 1 秒，跨所有预取运行共享）。没有加 `config.yaml` 字段。
- **选项：** A 维持现状（推荐，因为限速值不对用户暴露、不涉及配置校验与热更新）｜ B 加 `scrapers.prefetch_interval_ms` 配置，0 表示关闭，可让用户调慢或调快。
- **不处理会怎样：** 用户无法调整限速；需要时改常量。
- **归谁裁：** 下一次结算
- **状态：** open

## D52 · 票 05 · 旧批量刮削的应用层代码仍留着，只剩「重试历史运行」一条入口

- **问：** 两个批量刮削 HTTP 入口改为启动预取后，`intelligence.Service.ScrapeAll` / `ScrapeLibrary` 与 `Restarts()` 里的 `scrape` 两个变体只会被任务中心里历史 `scrape` 运行的「重试」调到，仍会生成取第一条结果的提案。
- **已做：** 保留，未删；删除要同时改十几处 api 测试与任务派发表，超出本票。
- **选项：** A 下线旧刮削任务体与重启声明，历史 `scrape` 运行的重试返回不支持（推荐，因为它是 spec 要下线的行为）｜ B 把历史 `scrape` 运行的重试改道到预取。
- **不处理会怎样：** 用户在任务中心重试一条旧的批量刮削运行，仍会排出一批首条结果提案。
- **归谁裁：** 票 20 或下一次结算
- **状态：** open

## D53 · 票 05 · 预取的变体、可续跑与全部来源失败时的处置

- **问：** spec 把「预取任务的变体与可续跑归属」留给实施；票没说所有来源都失败的系列算不算有证据包。
- **已做：** 身份为 `identification_prefetch`，全库挂系统作用域、单库挂库作用域，变体留空（两者靠作用域区分，不是同作用域上的第二身份）；不登记重启函数，所以不是词汇表意义的「可续跑」，中断后由人再发起，再发起只处理还没有证据包的系列，没有待预取系列时不建运行。所有来源都失败时不存证据包，系列留在「待预取」里，下次运行重试；至少一个来源可用就存，失败来源记 `unavailable`。扫描收尾串联的预取（票 07 之类）是否另立变体，留给那张票按判据定。
- **选项：** A 维持现状（推荐）｜ B 登记为可续跑、进程重启后自动接着跑；或全部失败也存一个「全不可用」的包，交给领取侧说明。
- **不处理会怎样：** 进程重启打断的预取要人手动再点一次。
- **归谁裁：** 下一次结算
- **状态：** open

## D54 · 票 05 · 新增所有者只读接口 `GET /api/series/{id}/identification/evidence`

- **问：** 票要求集成测试断言证据包内容，但证据包的领取（票 06）还没有；没有外部可观察的读取，测试只能查表，违反「不断言内部表结构」。
- **已做：** 加了管理员专用的只读接口，返回存储的证据包（含封面 URL 与来源条目标识）；没有包时 404。
- **选项：** A 保留，日后给系列详情页的识别区用（推荐）｜ B 票 06 落地后改由 MCP 领取断言，删掉这个接口。
- **不处理会怎样：** 多一个管理员只读接口。
- **归谁裁：** 票 06 / 16
- **状态：** settled（票 06：选 A 保留。领取落地后 06 的集成测试经 MCP 领取断言证据包，05 的预取测试仍用此接口读未领取系列的包；它也是系列详情页识别区的现成读取。）

## D81 · 票 06 · 领取为空的第三种原因「全部已被领取」

- **问：** 票只列了「全部处理完毕」与「预取尚未就绪」两种空原因；还有第三种：证据包已就绪的未处理系列全在别的租约下（`identification.Claim` / `emptyReason`）。
- **已做：** 加了 `empty_reason: "all_claimed"`，优先级 all_claimed > prefetch_pending > all_processed。
- **选项：** A 三值并存（推荐，agent 能分辨「等租约到期」与「等预取」）｜ B 把它并入 prefetch_pending，只留两值。
- **不处理会怎样：** 工具多一个枚举值，描述已写明。
- **归谁裁：** 下一次结算
- **状态：** open

## D71 · 票 18 · 并发添加同一对系列的反向关系可能各插一行

- **问：** `series_relations` 只有 `UNIQUE(source_series_id, target_series_id)`，没有无向唯一。`enrichment.Service.AddRelation` 与既有 `organize.Relations.Create` 都是先 `FindExistingSeriesRelation` 再插入，两个并发事务分别写 A→B 与 B→A 时都能通过检查。
- **已做：** 沿用既有 `Relations.Create` 的检查方式，未加约束。
- **选项：** A 加无向唯一索引（`min/max` 表达式索引），迁移前先去重（推荐，因为两个入口一并收口）｜ B 写事务改 `BEGIN IMMEDIATE`。
- **不处理会怎样：** 极少数并发下一对系列有两条方向相反的关系；撤销各自只删自己那行，不会误删。
- **归谁裁：** 下一次结算
- **状态：** open

## D91 · 票 09 · 系列还没有证据包时重搜怎么办

- **问：** 票 09 让实施决定：系列没有证据包时重搜是新建一个包还是拒绝。见 `internal/application/identification/research.go` 的 `mergeResearch`。
- **已做：** 新建：本地线索照预取取（含 ComicInfo），`queries` 填确定性搜索词（未搜过），候选只有本次重搜的结果；全部来源失败时不写包。
- **选项：** A 新建（推荐，因为预取全来源失败的系列正是最需要人工换词的，拒绝会让它卡死）｜ B 拒绝并提示先跑预取。
- **不处理会怎样：** 新建的包 `queries` 里的词并没真搜过，读包的人可能误以为搜过；`fetched_at` 是重搜时间，30 天刷新会按它算。
- **归谁裁：** 用户
- **状态：** open

## D92 · 票 09 · 「每来源候选有上限」与「原有候选不丢」怎么同时成立

- **问：** 两条验收在重搜时冲突：包里已有 3 条，再并入就超过 3。见 `internal/application/identification/prefetch.go` 的 `searchInto`。
- **已做：** 上限按**每次搜索新增**算：每来源每次重搜最多新增 3 条（已在包里的、排除的不占额度），原有候选全保留，所以一个来源的总数随重搜次数增长。
- **选项：** A 如上（推荐，保住「不丢」这条硬约束，且 agent 读包的体积仍有界：每次重搜每来源 ≤3 条）｜ B 每来源总数封顶（如 6），超出时丢最旧的未确认候选。
- **不处理会怎样：** 对同一系列反复重搜，包会持续变大，领取响应的 30 KB 量级会被个别系列撑破。
- **归谁裁：** 用户
- **状态：** open

## D93 · 票 09 · 重搜记录放在包里的哪儿，搜索词限制取什么

- **问：** 「记录本次搜索词和时间」与「限制长度和内容」票未给形状。见 `identification.ResearchRecord`、`cleanResearchQuery`。
- **已做：** 证据包加可选字段 `researches: [{query, at}]`（`omitempty`，原字段不动，06 读包不受影响）；`queries` 仍只放确定性词，`fetched_at` 不改。搜索词：去首尾空白后 1..100 个字符、不含控制字符、至少一个字母或数字。
- **选项：** A 如上（推荐，加法式不破坏包形状，且能区分服务端词与人/agent 的词）｜ B 把自定义词追加进 `queries`。
- **不处理会怎样：** 无行为风险；只是 `queries` 不含自定义词，读者要看 `researches`。
- **归谁裁：** 下一次结算

## D121 · 票 10 · 作者校正的「来源支持」只比对姓名，角色由调用方给

- **问：** 证据包候选的 `Authors` 只存姓名（`internal/application/identification/evidence.go` 的 `candidate`），角色在抓取时丢了；`enrichment.Service.CorrectAuthors` 无从按「姓名+角色」比对替换后的作者。
- **已做：** 取识别结论的每个来源 × 条目，在存储的证据包里找到该候选，用其姓名表作支持（`identification.Service.IdentifiedAuthors`）；`to.name` 须逐字等于其中一个姓名，`to.role` 由调用方给（非空、≤100）。证据包里找不到已识别条目时该来源不提供支持。
- **选项：** A 如上（推荐，因为角色是本地分类，来源角色体系各异，姓名才是可核对的事实）｜ B 证据包候选改存带角色的作者，校正要求角色也一致（要改包格式并重抓）。
- **不处理会怎样：** agent 可以给被支持的姓名配任意角色；收据里写明了理由与来源，可撤销。
- **归谁裁：** 工头
- **裁定：** 工头，2026-11-25：按 spec「沿用现有的系列内作者校正规则」，姓名+角色整体核对，不放宽。
- **状态：** settled（`identification.Service.IdentifiedAuthors` 改读票 07 的 `series_evidence_sources` 中已识别来源 × 条目的完整作者（含角色）；`enrichment` 的 `creditedCorrection` 交 `correctAuthors` 按原规则核对；`TestMCPAuthorAndCoverPrimitives` 断言角色不符被拒）

## D111 · 票 07 · 旧审核页的裁决经数据库触发器写识别侧，而不是经 `confirmIdentification`

- **问：** D41 裁定旧审核页应用 / 驳回要同步写识别结论 / 排除候选，派单说「经 `confirmIdentification`」。但审核页走 `proposal.Service.Apply/Reject`，事务由 `proposal.Store.ExecTx` 只交出 sqlc `Queries`，拿不到 `*sql.Tx`；在事务外补写则不原子。
- **已做：** 在 `internal/database/schema_identification_triggers.sql` 加两个 `AFTER UPDATE OF status ON metadata_reviews` 触发器（pending→applied 写人工确认结论，pending→rejected 写排除候选），取法与 `DeriveHistory` 同；与 `confirmIdentification` 同为 INSERT OR IGNORE，不补充（提案应用已写过字段）。经 agent 旧裁决工具推进的 applied 同样记为 human（那批工具随本 effort 下线）。票 19 已下线这批工具（`library_enrich_metadata{,_batch}` 的 adjudication 不再有 agent 入口），此后不会再有经 agent 推进的 applied。
- **选项：** A 触发器（推荐：与提案写事务天然原子、覆盖单条与批量入口、不改提案模块边界）｜ B 给 `proposal.Service` 加事务内回调并让 `ExecTx` 交出 `*sql.Tx`，回调里调 `confirmIdentification`。
- **不处理会怎样：** 识别侧规则在 Go 与 SQL 各有一份（`history.go` 的常量与触发器），改取法要改两处。
- **归谁裁：** 用户
- **状态：** open

## D112 · 票 07 · 作者已有值时，其它来源不再补缺失角色

- **问：** 票说「作者以优先级最高的来源为准，其它来源只补充缺失的角色」，又说「只补空值」。系列已有作者（人或 ComicInfo 写的）时，是否还按来源补缺失角色，票没说。见 `enrichment.Service.Identified` 与 `identifiedAuthors`。
- **已做：** 作者为空时才补：取优先级最高的有作者来源整组，其余来源只补它没有的角色；已有作者一个不动。第二个来源晚到时作者也不再变化。
- **选项：** A 如上（推荐：作者没有逐人来源记录，非空集合多半来自 ComicInfo 或人工，与「只补空值」一致）｜ B 非空时也按来源补缺失角色。
- **不处理会怎样：** 先识别了一个只有作者没有作画的来源，后到来源的作画不会补进来，需要人或作者校正原语补。
- **归谁裁：** 用户
- **状态：** open

## D122 · 票 10 · 旧集成测试只部分迁到新原语

- **问：** `mcp_authors_test.go`、`mcp_covers_test.go`、`mcp_cover_cancel_test.go` 大量断言的是「文字 + 封面 / 作者在同一次 `library_enrich_metadata` 中一起生效」与提案裁决，新原语按票只做单一类改动，没有对应入口。
- **已做：** 新增 `internal/bootstrap/mcp_author_cover_primitives_test.go`，在新原语上用等价断言覆盖：系列内校正、共享记录不动、被替换者须属当前组、替换者须有已识别来源支持（未识别候选与杜撰均拒）、整组期望值冲突、锁冲突、重放与同键异参拒绝、收据可查可列、撤销；封面的同系列归档书、页码越界、未比较拒绝、成功、撤销、人工封面冲突。旧测试原样保留，继续守旧工具（票 19 才下线）。`ImproveCover` 内部走 `Apply` 的同一条封面路径，故旧测试里的封面准入、取消、清理断言对新原语同样成立。
- **选项：** A 如上，旧测试随票 19 下线旧工具时删改（推荐，因为在旧工具仍在时改写它们只会丢覆盖）｜ B 现在就把旧测试逐条改写到新原语，组合文字+封面的场景删掉。
- **不处理会怎样：** 两套测试并存到票 19。
- **归谁裁：** 票 19
- **裁定：** 工头，2026-11-25：取消与清理两类断言现在就在新原语上跑。
- **状态：** settled（`internal/bootstrap/mcp_author_cover_primitives_cleanup_test.go` 的 `verifyPrimitiveCoverCleanup` / `verifyPrimitiveCoverCancellation`，由 `TestMCPAuthorAndCoverPrimitives` 调用；旧测试留守旧工具，票 19 删）

## D191 · 票 19 · 补充核心里只剩提案证据与 adjudication 分支没有调用方

- **问：** 下线 `library_enrich_metadata{,_batch}` 后，`enrichment.Service.Apply` 的唯一调用方是 `ImproveCover`（只选 cover、不带提案）；`proposalEvidence`、`Input.Adjudication`、`adjudication.go` 与 digest 里的提案/裁决字段在生产中再无入口。票说「只为旧链服务的代码随之移除」，但又说「补充核心……不受影响」，且这些分支被冻结摘要测试（`digest_test.go`）与 `service_test.go` 的回放/撤销守卫用着。
- **已做：** 删掉了 `Batch`；把 `Evidence` 接口改成 enrichment 自有的 `ConfirmedProposal`，装配根传 nil，于是任何 `proposal_ids` 都被拒绝（`ErrDenied`）。提案与裁决分支的代码留着，守卫测试照旧跑。
- **选项：** A 保持现状（推荐：改动小，旧收据的摘要与撤销不受影响，生产已无入口）｜ B 再开一票，把 `Apply` 收成「cover 选择」专用，删掉提案证据、adjudication 与相关摘要字段，并把仍要守住的回放/撤销断言改用识别补充或封面原语表达。
- **不处理会怎样：** `enrichment` 里留着约两百行生产不可达的提案裁决代码。
- **归谁裁：** 用户
- **状态：** open

## D192 · 票 19 · 下线读当前值的工具后，作者与封面原语的期望值从 `library_get_series` 取

- **问：** spec 把 `library_get_enrichment_state` 列入下线，但留下的 `library_correct_series_authors`（`expected_authors`）与 `library_improve_series_cover`（`expected_cover`）都要求调用方给出当前值；证据包里没有作者分组与封面状态，下线后 agent 无处可读。
- **已做：** `library_get_series` 的结果附带 `current`（即原 `enrichment.State`：各字段当前值、锁、作者与封面状态），两条原语的描述指向它；`internal/api/mcp.go` 的 `mcpSeries`。
- **选项：** A 并入 `library_get_series`（推荐：不新增工具，读系列本就是 read）｜ B 把当前作者与封面状态放进证据包｜ C 保留一个更窄的只读工具。
- **不处理会怎样：** 不处理就是 A。
- **归谁裁：** 用户
- **状态：** open

