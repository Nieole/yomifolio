---
id: mm-api
type: module-design
status: active
title: HTTP 与客户端协议适配
parent: mm-architecture
references: [mm-adr-0003, mm-adr-0007, mm-database, mm-adr-0014, mm-adr-0019, mm-adr-0022, mm-catalogsearch, mm-identification]
---

## 责任与入口

把 HTTP 与客户端协议转换成应用调用：解析路径和请求、会话与管理员授权、CSRF、响应及错误映射。Web API、OPDS、Mihon、KOReader 保留各自认证和协议兼容语义，不因共用进程而合成一个授权入口。

只接受经过授权的用户身份；阅读写入显式传递该用户，不能从请求任意指定另一个人。用户名契约归 `mm-adr-0003`，任务寻址归 `mm-adr-0007`。

`/api/health/report` 的 `scope=library` 只列书与系列问题，可用 `library_id` 限定资料库。仅管理员可用 `scope=site` 查看跨库重复和未匹配同步记录，此时不接受 `library_id`。省略范围时，只有未指定资料库的管理员取得两类合计。

## 会话 Cookie 兼容

新会话使用 `yomifolio_session`；仅在请求没有新 Cookie 时读取旧 `mm_session`。新 Cookie 即使为空、失效或非法也不得回退旧值；被选名称出现重复 Cookie 时拒绝认证。旧会话验证及适用的 CSRF、角色和强制改密校验通过后换发新 Cookie 并清除旧名，保持令牌、用户和 CSRF 不变；名称过渡本身不延长有效期，滑动续期仍须服务端更新成功后才下发。公开状态端点验证旧会话成功时也按现有到期时间换名。

登录、首次建管理员及改密建立新会话时清除旧 Cookie；登出撤销请求携带的两种名称下的会话令牌及当前会话，并清除两种 Cookie，防止旧登录复活。写入与清除沿用 `Path=/`、HttpOnly、SameSite=Lax 及同一 Secure 判定，不降低既有 CSRF、授权或代理信任规则。

## 边界

控制器可直接使用藏书查询、协议投影与缓存适配，不在此重建阅读、编排、提案或迁移事务。后台工作的声明与重启配方归应用能力；这里映射任务控制、历史和 SSE 快照，不持有另一套准入。`/api/events` 的每帧是事件名（`ServerEventName`）、冒号与 JSON 载荷：`refresh` 带刷新作用域投给所有角色，`run_snapshot`、`run_live` 带推送帧只投给管理员。

管理员通过 `GET /api/system/runs/{runID}` 按运行编号读取 `RunSnapshot` 及当前控制能力，运行缺失返回 `404 run_not_found`。重试仍按任务编号发起。

`NewTransport` 创建认证、事件 broker、运行投影及缓存/内容效果等技术 leaves；`Transport.Bind` 接受显式家庭能力与窄查询，在共享鉴权子树下组合 `Host`。`Host` 不构造应用、不持有 Runtime 或全量 Store，生产资源创建与恢复启动归 `bootstrap.Open`；底层服务不回调 HTTP 请求处理器。响应契约与前端生成类型须一致，协议差异在各适配器内消化。

`NewTransportWithSources` 接收生产装配根传入的外部客户端工厂，HTTP 来源请求和应用来源端口共享这些工厂；接缝契约归 `mm-bootstrap`，不允许替换业务能力。`NewTransport` 等价于不覆盖来源的生产默认装配。

## 类型化 JSON 路由与拒绝目录

浏览器用的 `/api` JSON 路由全部经类型化路由 adapter 登记（`mm-adr-0019`），没有手写答复的 JSON 路由；Mihon、OPDS、KOReader 设备端点、MCP、`/api/events` 与二进制路由各守自己的协议，不经 adapter。

登记：`jsonRoute(r, method, pattern, status, refusals, handle)` 用于不读 JSON 体的路由（multipart 上传也是，表单由 handle 自己解析），handle 形如 `func(*http.Request) (View, error)`；`jsonBodyRoute(..., handle, options...)` 的 handle 形如 `func(*http.Request, In) (View, error)`。

- 成功状态码按路由固定：创建资源的回 201，启动运行（入队）的回 202，其余回 200。一条路由有两种成功结果时用视图里的枚举字段区分，不换状态码。答复不重复状态码：视图里没有恒为 `ok` 的 `status`，没有别的可答时是空对象 `{}`。
- JSON 体解不出（含空体、超过路由上限）回 400 `invalid_body`，handle 不运行。`optionalBody` 让空体代表零值输入；`bodyLimit(n)` 把这条路由的体积上限压到全局上限之下；`knownFieldsOnly` 让写了输入没声明的字段的体也回 `invalid_body`，用在拼错一个字段就会悄悄少给一项授权的地方（MCP 凭据、撤销与清理）。
- 视图经 `jsonResponse` 这一个出口写出：非管理员照常经 `redactHostPaths` 脱敏，视图里的 nil 切片一律编码成 `[]`（字节切片除外）。整个家庭不缓存时用 `noStore` 中间件包住它的路由组，拒绝也带 `no-store`。
- 版本前提：视图实现 `versioned`（`version()`）时，adapter 把它的版本写成 `ETag`；保存这类资源的请求在 `If-Match` 里带回读到的版本，由保存它的用例在同一次保存里比对（系统配置与 KOReader 设置都经 `configuration.Service`）。缺 `If-Match` 答 428 `version_required`，不是当前版本答 409 `version_changed`，两行都在 `sharedRefusals`。
- 视图或被拒的错误实现 `headerSetter` 时，adapter 让它写自己的响应头：开始、改名或结束浏览器会话的答复带的 Cookie（`sessionCookies`），登录被限流时的 `Retry-After`。
- 路径 ID 用 `parseID`：不是正整数就返回 `errInvalidID`，答 400 `invalid_id`。Mihon、OPDS 与二进制路由用 `rawPathID`，对 ID 的答复保持原样。
- 查询参数：没给或给了空串取默认值；给了却不是这条路由收的值（不是数、越出上下限、不在可选值里）一律返回 `errInvalidQuery`，答 400 `invalid_query`，不回落默认值，也不夹到上下限。辅助函数各读一个参数：`parseQueryInt`（`int` 或 `int64`，带默认值与上下限）、`requiredQueryInt`（必须带）、`parseQueryBool`（`1/true/yes/on` 与 `0/false/no/off`，不分大小写）、`parseQueryChoice`（可选值之一，区分大小写）、`parseQueryFloat`（带上下限，没给是 nil）。handle 逐个调用它们，不做通用绑定；上下限与可选值写在调用处，取自所属用例的常量（如 `organize.MaxSmartCollectionPageLimit`、`database.HealthIssueTypes`）。书架的游标是服务端发的，用不上时按 offset 取这一页（`database.ErrSeriesCursorUnusable`），不算参数不合法；全局搜索的参数另由 `mm-catalogsearch` 约定。

按书明细仅从会话取得读者身份，在计数和分页之前应用 `metric`。首页 `started` 与 `unread` 不接受年月，回顾 `touched` 与 `completed` 要求 `year`，省略 `month` 或传零查全年。计量口径见阅读契约。

资料库列表 `GET /api/libraries` 按当前账号的顺序返回，`pinned` 表示置顶。登录用户用 `PUT /api/preferences/libraries` 提交完整可见库 ID 排列 `order` 和开头置顶数量 `pinned_count`。保存仅影响本人，新库追加，删除和改名不改变其余库的相对顺序。

管理员通过 `GET /api/libraries/{libraryId}/removal-impact` 查看当前索引数量。自定义字段按系列键值对计，进度按读者与书的组合计，不返回读者身份。移除按库 ID 操作，提交前检查迁移保护与占用。已恢复文件监听时返回 `watcher_restored`，恢复失败时警告含 `watcher_restore_failed`。

首页布局 `GET /api/preferences/home` 只返回本人的可见模块顺序。用 `PUT` 提交 `modules` 数组（空数组表示全部隐藏），或仅提交 `reset: true` 删除自定义排列。拒绝重复、未知和越权模块，读取按当前角色过滤。`GET /api/stats/dashboard` 的 `library_sizes` 仅向管理员提供数据，普通账号收到空数组。

文件夹目录 `GET /api/books/folder` 沿用登录读者的目录权限，要求正数 `libraryId`。`folder` 为空表示根目录，否则是正斜线分隔的库内相对目录。仅按此库已收录书的路径推导直接子项，按名称稳定排序后分页（`page` 从 1 起，`limit` 默认 60）。空库根目录用 `empty_library` 说明扫描状态。`FolderPage` 返回总数和各项的名称、目录标记、封面书与对应系列 ID。拒绝越界输入，缺失目录返回 404。

从系列定位时传正数 `locateSeries`，不指定目录或后续页。校验资料库、系列与已收录书的归属及文件可访问性。系列目录返回相对目录 `folder`，根目录散书返回目标页 `page` 与文件标识 `focus_book_id`。目标缺失时返回 404。

按书目录 `GET /api/books/search` 返回 `BookCataloguePage`，每本书保留独立身份、分卷、系列与资料库。`libraryId=0` 覆盖首页总册数范围，指定资料库和书名或系列关键词 `q` 后再计数和分页。按书名与书 ID 同向排序（`dir=asc|desc`），`page` 从 1 开始，`limit` 沿用系列分页上限。

管理员用 `POST /api/series/bulk-edit/selection?libraryId=…` 预览指定系列及改动，只有 `execute` 为真才写入。必须显式指定库，0 表示全站。执行结果按 ID 分为已保存、失败、未处理，统计刷新失败属于已保存的子集。

管理员用 `GET /api/series/matching-ids` 按书架分页的资料库和筛选条件一次取回全部系列 ID，不受分页与游标影响。`POST /api/collections/{collectionId}/selection?libraryId=…` 仅接受确认后的 `series_ids`，按 `CollectionSelectionResult` 返回实际结果。两端均要求显式传入 `libraryId`（0 表示全站）。

读视图是各家庭放在自己旁边的纯结构体，不引用 `database.*` 行或 `sql.Null*`；可空字段是不带 `omitempty` 的指针，答 `null`。经 adapter 下发书的路由都用书视图 `BookView`：阅读要显示的字段加这位读者的进度、`file_modified_at`（供系列页本地按修改时间浏览排序）与代替封面路径的 `has_cover`；书信息与上一本、下一本（`book-info`、`book-prev`、`book-next`）都答它，方向上没有书时分别是 404 `no_previous_book`、`no_next_book`。页清单 `GET /api/pages/{bookId}` 只列页号（`PageView`），归档打得开却一页都没有时答 `[]`，由阅读器说「没有页」（核对入口 `book_views_routes_test.go`）。系列视图 `SeriesView` 携带当前生效的规范排序模式 `book_sort_mode`（`SeriesBookSortMode`：`auto` / `natural` / `modified_at` / `manual`）；系列上下文 `SeriesContextResponse` 的书按服务端**系列书序**（`booksort` 与物化的 `canonical_order`），每卷的 `book_ids` 按同一书序列出这一卷的书。阅读器与继续阅读始终严格遵循服务端**系列书序**；系列页可在浏览器本地做展示层的**浏览排序**（按系列书序/名称/修改时间与正倒序），不重新分卷、不改动服务端顺序或阅读导航（核对入口 `series_context_routes_test.go`）。管理员在 `/api/series/{seriesId}/book-order/` 下经 `jsonBodyRoute` 管理**系列书序**（受 `admin` + CSRF 保护，答 `SeriesBookOrderState` 并发布目录刷新）：`PUT /mode` 切换排序策略（首次切入 `manual` 且无手工顺序时按当前有效序步进快照，切回自动策略保留已有 `manual_order`）；`PUT /manual` 接受 `{volume, book_ids}`（空串为独立区），校验非空、无重复、同系列与同分卷（拒绝码 `manual_order_books_required`、`manual_order_duplicate_book`、`manual_order_book_foreign`、`manual_order_volume_mismatch`），按步进写入 `manual_order` 并将并发新扫入未提交的书留空落在卷末按 `auto` 排，同时切至 `manual`；`POST /reset`（可选体 `{volume?, mode?}`）清空指定分卷或全系列 `manual_order` 并按需切回自动策略；三者均在事务内重算 `canonical_order` 与 `series_stats`（核对入口 `series_book_order_routes_test.go`）。书架分页（`GET /api/series/search`）按 `author`、`tag` 匹配完整名称，含逗号的名称也作为单值。缺省时分别兼容逗号分隔的 `authors`、`tags`。每一项是 `SeriesListItem`：系列视图加封面、去重的作者筛选名（`author_names`）与这位读者的进度，不是查询行，SQL 列别名不进契约（核对入口 `catalogue_routes_test.go`）。智能书架的成员页与快照预览（`/api/collection-views/smart/{id}/…`）的每一项也是 `SeriesListItem`，未展开的 `author_names` 为 `null`；往合集加系列、保存智能书架（同名即覆盖）与固化快照都算创建，回 201；合集、合集视图与智能书架的拒绝在 `collection_refusals.go`（核对入口 `collection_routes_test.go`、`collection_view_controller_test.go`、`smart_filter_controller_test.go`）。

浏览器的阅读进度上报答 `ProgressReportResult`，`outcome` 是 `updated`（成为这位读者的位置）或 `unchanged`（重放、陈旧或同页），离线补传逐条答 `reading.SyncStatus`；Mihon 的同名进度路由不经 adapter，照旧答它协议里的 `status` 与 `outcome`。未带确认范围时，标记阅读状态按批原子提交，后面的批次失败时前面的已经写进去：答 500 `read_marks_incomplete`，详情 `committed_book_ids` 列出写进去的书，页面据此重读而不当作一本没标。核对入口 `progress_routes_test.go`、`read_marks_routes_test.go`。

`DELETE /api/history/{bookId}` 只操作会话读者的单本历史。没有该条目时同样返回 200 和 `book_id`，不暴露其他读者的记录。

批量精选与系列读态请求可带 `library_id`（0 为跨库）确认范围。服务端只处理提交的系列 ID，按实际执行结果在 `selection` 中分别列出成功、失败与未处理的系列。精选只对管理员开放，读态仅改会话用户的数据。系列读态要求全部书生效才算成功，重试时仍有效的同一操作也计入。写入失败列入失败项，较新进度阻止标记的系列列入未处理项。两组中部分生效的系列另在 `selection.partial` 列出，不重复计入总数。超限在写入前拒绝。

仪表盘与统计页的面板（`/api/stats/…`、`/api/recommendations`）、书签与阅读时长都经 adapter 登记，答的都是这位读者自己的数据，书库规模除外。继续阅读 `ContinueReadingItem` 只返回书，下一本没有进度时页码与时间为 `null`。推荐 `Recommendation` 中的关联系列用 `relation_type` 和 `source_series_name` 说明来源。阅读时长由 `navigator.sendBeacon` 上报，带不了 CSRF 头：`isCsrfExempt` 只免 `POST /api/books/{id}/reading-time` 这一条的 CSRF，会话照要。书签按读者隔离，保存答 201，同一页再存是改笔记；不是这位读者在这本书里的书签一律答 404 `bookmark_not_found`。核对入口 `insight_routes_test.go`、`bookmark_routes_test.go`、`reading_time_routes_test.go`。

审核（`mountReviews`、`mountSeriesReviews`）：元数据提案的单条裁决答 `MetadataReviewApplication`，`outcome` 为 `applied`、`partial`、`locked_skipped` 或 `no_changes`，后两种一个字段也没写、提案仍待裁决，不是故障；提案不存在答 404 `metadata_review_not_found`，已被别处裁决答 409 `metadata_review_not_pending`。批量裁决一次至多 100 条（超出答 400 `metadata_review_batch_too_large`），逐条归进 `applied`、`partial`、`rejected`、`skipped`、`conflict`、`failed` 各桶，被抢先落 `conflict` 而不是 `failed`。审核汇总、系列识别待办和元数据审核列表仅管理员可读，以 `library_id` 筛选资料库，省略或 0 为全部。汇总的 `total` 为同范围待处理系列数 `identification` 与待审提案数 `metadata` 之和，排除 KOReader 未匹配诊断和历史分组。核对入口 `metadata_review_routes_test.go`、`review_inbox_summary_test.go`、`retired_grouping_test.go`。

拒绝：handle 返回领域错误，adapter 先查路由登记的拒绝表，再查 `sharedRefusals`。一行（`refusal`）写明：用 `errors.Is` 匹配的错误、状态码、`code`、文案键，可选 `retryAfter`（秒，写成 `Retry-After`）与 `detailOf` 声明的有类型详情；详情里带文案时用 `localizedDetailOf`，按界面语言取。没有 `err` 的行按详情的错误类型（`errors.As`）匹配。答复是 `{code, error}` 加详情结构体的各字段并列；详情先经同一出口脱敏。

- `sharedRefusals` 是请求层的拒绝：`authGate` 在路由之前的 401 `login_required`（没有有效会话）、403 `csrf_invalid`（写请求的 `X-CSRF-Token` 不对）、403 `admin_required`（普通账号碰管理员路由）、403 `password_change_required`（初始密码还没改），`authGate` 经 `writeRefusal` 答出同样的 `{code, error}`；以及 `invalid_id`、`invalid_body`、`invalid_query`，版本前提的 428 `version_required` 与 409 `version_changed`，任何碰资料库的用例都可能遇到的 409 `relocation_protected` 与 503 `library_unavailable`（`Retry-After: 1`，详情 `conflicts` 列出占着资料库的阅读与运行，资料库因删除、迁移等别的操作关闭时为空数组），同样的任务已在运行时启动不了的 409 `task_already_running`，以及读不到书的字节时的四条存储故障：503 `storage_offline`（`Retry-After: 30`）、404 `file_missing`、422 `archive_unreadable`、500 `path_unreadable`，详情都是 `StorageFailure`（资料库与文件路径，对普通用户也不脱敏）。存储故障由 `contentHTTP.storageFailureOf` 分类、记日志并作为错误交回；类型化路由直接返回它，页图、整卷下载这些二进制路由（Mihon、OPDS 的同名路由也是）经 `writeStorageFailure` → `writeRefusal` 写出同一条拒绝。同一个领域错误在某个用例要答得不同（如删除资料库遇占用答 `library_busy`），在该用例自己的表里写那一行，自己的表先查。
- 哪张表都没有命名的错误答 500 `{code: "internal"}`，不带 `error`，原错误经带 ctx 的 slog 记进服务端日志；前端落到调用处自带的本地化兜底。经 adapter 的路由不把 `err.Error()` 发给用户，视图里也不带：后台工作的失败按原因归类成枚举（外部库会话的 `failure`、作品群状态的 `status`），原文只记日志。
- 拒绝表映射领域错误，不映射 `sql.ErrNoRows`：资料库不存在是 `database.ErrLibraryNotFound`（查库结果经 `database.LibraryFound` 得出），别的记录查不到不会被答成资料库不存在。例外是迁移的 `relocation_not_found`：迁移存储的查询原样返回 `sql.ErrNoRows`，这条拒绝的文案同时指资料库、检查与操作（核对入口 `TestNoRefusalAnswersAMissingRowOfAnyQuery`）。
- `code` 在整个包里只对应一种状态码、一个文案键和一种详情类型（含「没有详情」）。详情是结构体，不用 `code`、`error` 作字段名。
- 文案键在后端消息表里，按 `X-App-Locale`／`Accept-Language` 取中英文案（`apiText`）。家庭自己的拒绝文案放在自己的消息表里、紧挨它的拒绝表，并登记进 `messageTables`；一个键只在一张表里，中英两版都要有。

契约清单：`Contract()` 从 `mountTypedFamilies` 挂出的路由树读出全部类型化路由（方法、模式、状态码、视图、输入）与各表的拒绝码（带详情类型），`cmd/tsgen` 据此生成视图与输入的接口、拒绝码联合 `RefusalCode` 与按码取详情的 `RefusalDetails`；前端 `errorCode` 返回这个联合，前端不手写后端答复的形状。视图字段用到的具名字符串类型在自己包里声明了常量的，生成这组常量的字面量联合；视图不得含 `database/sql` 类型或 `internal/database` 的结构体（那里的具名字符串类型照常生成联合），tsgen 遇到就失败。`cmd/tsgen` 手工列出的只有不经路由的契约：运行推送载荷、刷新帧的作用域与事件名，以及前端要遍历取值的字面量联合（`valueLists`，如排序字段 `database.SeriesSortField`），它们另生成只读数组 `<名字>Values`。没有字段的视图生成 `Record<string, never>`。`mountTypedFamilies` 用 nil 接收者挂各家庭，所以家庭的挂载方法只取接收者的方法值，不读字段。加一条路由时：

- 经 `jsonRoute`／`jsonBodyRoute` 登记，它所在家庭的挂载方法在 `mountTypedFamilies` 里，路径前缀与 `Host.SetupRoutes` 一致；
- 拒绝写进家庭的表，文案进家庭的消息表。

核对入口：`route_contract_test.go` 的 `TestEveryBrowserJSONRouteIsTyped`、`TestContractDeclaresTheTypedRoutesTheServerMounts`、`TestEachRefusalCodeMeansOneThing`、`TestEveryMessageKeyHasBothLanguagesInOneTable`；`authGate` 的拒绝见 `TestSessionGateRefusalsCarryACode`，查询参数见 `query_params_routes_test.go`；adapter 自身的保证见 `typed_route_test.go`，协议路由的 ID 答复见 `TestProtocolAndBinaryRoutesAnswerMalformedIDsAsBefore`；`cmd/tsgen` 的 `main_test.go`。

管理员通过 `POST /api/series/{seriesId}/comicinfo` 提交确认时的完整书目 `ComicInfoWriteRequest`。按书 ID、文件名与分卷核对，空清单、重复项或与当前系列不一致时返回 409 `comicinfo_targets_changed`，不启动写入。成功答复是运行准入，完成、部分失败和取消后的文件结果以该运行为准。

## 藏书名称搜索

名称匹配语义归 `mm-database`；全局排名、去重、分数与游标语义归 `mm-catalogsearch`，HTTP 不另定义排序或 score。`GET /api/search` 的 target 默认 all，all 搜索系列和书，支持 series、book 与 title（book 别名），author 单独检索作者；非法 target 返回 400 `invalid_query`。limit 默认 20，显式参数须为单个十进制正整数且不超过 100，非法值返回 400 `invalid_query`。cursor 省略或为空表示首批；游标规则归 mm-catalogsearch，无效、重复或上下文失配的游标，以及非法查询串编码，返回 400、稳定 code 为 invalid_search_cursor。每次请求仍由现有 authGate 重新校验会话和当前账号，游标不绕过授权。

具名 `SearchResult`、`SearchHit` 与 `SearchHitFields` 纳入 tsgen：保留 hits、total_hits、max_score 及原身份和 fields，新增 has_more 和 next_cursor；hits 始终为数组，末页游标为空字符串。total_hits 只表示当前批条数，不是全局总数或累计数。空关键词、归一化为空或无命中均返回同一空批形状，不进行目录全匹配；资料库与协议的无关键词目录浏览语义不变。

资料库筛选在分页前执行，原排序与游标不变；OPDS 与 Mihon 保留各自分页和上限，以真实命中总数生成分页状态或导航，不能拿某页条目数冒充总数。HTTP 回归以真实 SQLite 和独立字面命中集合验证，还覆盖旧库升级、增量写入及实际维护任务后的查询。

## Mihon 目录契约

`/api/mihon/v1` 与 OPDS 保留独立协议开关和站点账户 HTTP Basic 鉴权；要求改密的账户须先在网页完成改密，无站点账户时仅允许首启匿名访问。连接信息必须准确反映此条件，不能把会话入口放行解释成资源免认证。

系列搜索未指定 `sort` 且无其他筛选时使用跨库相关性搜索；显式排序与资料库、作者、标签、状态筛选必须在分页前共同执行，不能先跨库分页再过滤。系列详情在原有字段之外返回本系列的 `authors`（名称与角色）和 `tags`，无元数据时为数组；目录列表不为详情元数据引入逐项查询。

## Mihon 页级同步契约

同一协议鉴权子树内，`GET /capabilities` 声明 `sync_revision: 1`、一基页码、服务端同步能力、按校准发生时间合并、同刻保留现有胜者、未来容差秒数和无批量入口；它不宣称官方 Mihon 客户端具备翻页同步能力。`GET /time` 返回 UTC 高精度 `received_at` 与 `sent_at`，客户端以往返测量建立时钟锚点，不能把重连时刻当作离线阅读发生时刻。

`GET /books/{bookId}/progress` 返回当前授权用户的 `page`、`is_read`、`state`（`absent`、`position`、`cleared`）、`occurred_at`、胜出 `fact_id` 及 `server_time`。清除证据不因进度行删除而消失；无精确事实依据的旧位置保留页码但 `occurred_at` 为 null，不把历史本地墙上时间伪标成 UTC 事实时间。已有进度行可能仅包含已读标记，返回 `state: position`、`page: 0`；此时仅同步 `is_read`，保留客户端已有页码，不能伪造第一页或解释为清除。

原有单书 POST 保留 `page`、`updated_at`、`fact_id` 和原 `status`，新增 `outcome`（`applied`、`duplicate`、`stale`、`unchanged`）、提交的 `fact_id`、事务内 `authoritative` 快照与 `server_time`。ACK 只证明本次事务结束时的状态，后续并发事实仍可能覆盖；客户端不得以提交页码替代 ACK 中的裁决页码。

显式 `sync_revision: 1` 要求非空、最多 128 个可打印非空白 ASCII 字符的事实 ID，以及可由持久纳秒基准表达的非零 RFC3339 时间。超前服务端五分钟以上返回 422 `clock_error`，非法输入与未知版本返回 400 `invalid_sync`／`unsupported_revision`；不静默夹到接收时间。缺失或零版本保持旧写入兼容。同步数据和错误响应 `Cache-Control: no-store`；客户端持久保留事实 ID 与原校准时间、按原值重试，时钟错误保留待处理事实。校时不能证明任意失准设备离线事件的物理先后。

核对入口：`host.go`、`auth_username_case_test.go`、`collection_authorization_test.go`、`mihon_progress_test.go` 与协议控制器测试。生产装配顺序另经 `bootstrap` 的 HTTP 与恢复回归核对。

## MCP 与凭据管理

生产 `Host.SetupRoutes` 在 Cookie 子树外挂载 `/mcp`，显式消费装配根注入的 `delegated.Service`；不把 POST 等同于管理员写入，不读取数据库或创建运行时。采用官方 Go SDK 的 stateless Streamable HTTP / JSON 响应，支持 initialize、tools/list 与 `listingCapability`（`mcp_tools.go`）登记的工具；GET/DELETE 不建立持久会话，无事件恢复或服务器主动请求。工具 schema 与控制提示由 SDK 提供；权限裁决、运行归属、受限等待与断线语义仍由应用用例执行（`mm-application`）。静态 Bearer 凭据不是 OAuth，未提供 OAuth 发现、授权服务或交互登录。

每个 HTTP 请求都重新认证 Bearer，工具调用还按实际对象重查能力；不接受 Cookie、查询参数、重复 Authorization 或客户端指定的 Subject。当前工具不暴露凭据管理。`/api/mcp/credentials` 的 GET/POST 与 `/{credentialId}` 的 PATCH/DELETE 属管理员网页管理树，保留 Cookie、CSRF、当前角色及强制改密守卫。这几条与操作历史的网页路由经类型化 adapter 登记（`mountMCPAdministration`），整组 no-store，不回显摘要或历史密钥；签发是创建，回 201，签发结果的密钥不可记录在日志中。拒绝按 `credentialRefusals`：凭据不存在与当前账号无权管理读来相同，都是 403 `credential_denied`；限制不合法或收窄时想扩大是 400 `credential_invalid`；文案不带凭据或底层 SQL。

MCP 安全入口仅接受 `mcp.public_url` 配置的精确 authority；有 Origin 时须与该 origin 一致，重复 Origin 拒绝。SDK 的 localhost-only Host 检查由此更严格的单一 authority 检查替代，使显式 HTTPS 反向代理可用。HTTPS 的直连 TLS 或已配置可信代理的协议声明有效，Cookie Secure 的 always/never 不参与 MCP 判定；不信任 Forwarded Host。显式 LAN HTTP 还校验直连或可信代理报告的真实客户端为 private/loopback IP，可信代理缺失客户端地址时拒绝，公网明文不可用。请求体限制为 64 KiB，无记录协议 payload/Authorization 的 SDK logger；部署代理也不得记录这些秘密。

工具结果契约对所有工具一致：

- 每个成功结果在 structuredContent 之外都带一个文本块，内容是同一份 JSON，只读文本的客户端不读 structuredContent 也能拿到完整结果。
- 拒绝只有一句：`errMCPDenied`。它附下一步提示（ID 取自本凭据自己的查询结果；已是如此则说明授权不再覆盖，应上报而非重试），但对象不存在、跨资料库与能力不足读来完全相同，不泄露存在性。
- 工具描述不超过 400 字符，以一个可直接照抄的 `Example: {...}` 调用结尾，示例参数都在输入 schema 中声明。
- 工具清单按凭据当前的**有效**能力过滤（`delegated.Service.GrantedCapabilities` 与 `listOnlyGranted`）：凭据带着、`Authorize` 也会认的能力，所以普通用户的凭据只按 `read` 列。清单只披露授权，每个处理器仍自行鉴权。不在清单里的工具名（含已下线的）按 SDK 的未知工具统一拒绝。运行类工具随任一能力列出。
- initialize 的 instructions 由 `mcpInstructions` 按同一份有效能力生成：凭据能领取时先写主循环（领取 → 提交裁决 → 难判上报，有权限即直接写入、不请示人），再给清单里其余每个工具一句用途（`toolPurposes`；能力不同、用途不同的工具另写一句带 `metadata_write` 时的用途）。新工具须在那里补一句，否则说明会漏掉它。

核对入口：`bootstrap` 的 `TestMCPEveryToolResultCarriesItsJSONText`、`TestMCPListingFollowsGrantedCapabilities`、`TestInitializationExplainsTheMainLoopAndEveryListedTool`、`TestRetiredToolsAreNeitherListedNorAnswered`、`TestMCPDelegatedSeriesLifecycle`、`TestMCPAccountPasswordAndManagementIsolation`、`TestMCPRejectsUnsafeTransport`；独立凭据与交集规则归 `mm-application`，配置合法性归 `mm-config`。

发现工具只映射应用用例与结构化结果，查询条件、分页、证据及响应上限归 `mm-application`；工具描述提供条件交集、默认页长、硬上限与后继用法。不提供路径参数、任意磁盘读取或整书下载。

图片工具只调用应用完整用例，以 SDK v1.8.0 `ImageContent.Data` 的原始字节字段交付真实 `image/jpeg`，让 SDK 执行 base64 序列化，不能预先 base64 后二次编码。首个文本块是结构化元数据的 JSON 副本，其后 image content 与结构化 `images` 顺序一致；文本不重复图片字节。stateless SDK 的工具上下文不自行代表 HTTP 请求生命周期：ComicInfo 线索、图片工具和封面改善显式合并请求取消上下文，HTTP 断线、stdio EOF 取消上游后，在封面准备的 IO 等待时也归还读资格及图片/准备槽；封面改善沿用同一合并上下文直至事务提交，不在准备后脱离取消；这不改变已接纳后台运行的断线后继续语义。

所有 MCP JSON HTTP 响应在写入网络前受最终响应体硬上限约束，上限容纳两份应用结果（structuredContent 与其 JSON 文本副本）、64 KiB 请求体上限所界定的调用方 JSON-RPC ID 与 SDK framing；有界缓冲溢出后返回短 HTTP 413，不发出部分图片 JSON。应用预留不是任意长请求 ID 的豁免。该接口仍为 stateless JSON，不用此缓冲提供 SSE 会话恢复；stdio 代理沿同一 HTTP 契约转发。


## 系列识别工具与管理员接口

MCP 的识别工具只映射 `identification.Service` 与 `enrichment.Service` 的完整用例，身份来自认证凭据；工具名、所需能力与清单过滤以 `listingCapability` 为准，用途句以 `toolPurposes` 为准，用例契约归 `mm-identification`。

- 主循环是 `library_claim_series`、`library_submit_verdicts`、`library_research_series`（`metadata_write`）与 `library_identification_progress`（`read`）。凭据能领取时，initialize 的说明先写主循环。
- 原语中 `library_replace_identification`、`library_correct_series_field`、`library_correct_authors`、`library_improve_cover`、`library_add_series_relation` 与撤销挂 `metadata_write`；`library_get_series_authors`、`library_get_identification_images`、`library_find_duplicate_series`、`library_count_tags`、`library_report_series` 挂 `read`。所以只读凭据与普通用户的凭据能巡检与挂备注，不能领取或写入。`library_report_series` 的 `disputed_identification` 会改识别状态，另要 `metadata_write`（用户决定）：输入 schema 的分类 enum 与工具描述按有效能力生成，没有 `metadata_write` 的凭据看不到这个分类；授权在用例里另查，事务内被收回时拒绝并提示只能挂备注。
- `library_undo_metadata_operation` 拒绝撤销所有者网页操作留下的收据，以及跟随当前由所有者确认的识别的补充收据（`enrichment.ErrOwnerOperation`），提示改为上报；其它凭据的收据照撤销规则处理。
- 能逐系列判定的业务拒绝（裁决、撤换、改正）不是工具错误：结果逐项给 `problem` 代码与一句 `message` 下一步，成功项照常返回。格式错误与授权拒绝仍是工具错误，授权拒绝统一为 `errMCPDenied`。领取结果带 `next` 提示，空批带 `empty_reason`；`library_improve_cover` 得到冲突收据时附一句 `message`，指向 `protected_value_doubt` 上报。
- 提交、撤换、改正与补充类原语带 `request_key`；领取每次都是新的领取，重搜按搜索词去重、上报按分类去重，都不需要请求键。
- 取值有限的参数（裁决种类、上报分类、可改正字段、关系类型、标签排序）以 enum 写进输入 schema，弱模型直接从 schema 挑值，描述不必列一长串。
- `library_research_series` 的 `wait_ms` 上限 30000，与 `library_wait_run` 一致；等不到时返回 `running` 与 `run_id`，断线不取消运行。
- `library_get_identification_images` 的首个文本块是结构化结果的 JSON，其后按 `images` 顺序跟每张 `included` 的 JPEG；结果构造后在 API 层再量一次总大小，超出则整体报错，不发出截断的图片。

管理员网页的 `/api/identification/` 整个前缀只对当前管理员开放，读取也一样，因为结论带着凭据与账户归属；写命令沿用管理树的 Cookie、CSRF、当前角色与强制改密守卫。每个决定返回操作后的权威识别（挑候选另带补充收据 `operation_ids`），响应 no-store，新结构纳入生成契约。

- 读取与已审定：`GET series/{id}`；`PUT`、`DELETE series/{id}/owner-review`。
- 预取：`POST prefetch` 接受 `{"library_id": n}`，空体表示全库，回 202 与 `{run_id, series}`，`series` 为 0 时不建运行。网页的全库与资料库批量入口调它；不提供按首条结果批量生成提案的路由，库里留着的 `scrape` 运行照常显示但不能重试。
- 重搜：`POST series/{id}/research`，请求体 `{query, wait_ms?}`，回 202 与结果，与 MCP 共用用例。
- 待人工：`GET pending?category=&offset=&limit=`（默认 20、上限 50，`limit=0` 只回计数）；决定为 `POST series/{id}/identify {candidate_ids}`、`exclusions {candidate_id}`、`not-found`、`keep-identification`、`notes/{noteId}/close`。
- 手动搜索与详情：`PUT series/{id}/conclusions/{source}` 的请求体是 `{"result": <搜索结果>}`，按来源快照规则校验，LLM 等非目录来源回 400，挑中排除候选时响应带 `lifted_exclusion`；`DELETE series/{id}/conclusions/{source}` 撤回识别。
- 决定落到已经变了的系列时回 409 与 `code`：`not_pending`、`candidate_unavailable`、`not_a_note`，前端显示响应里的文案并据此重读这个系列；重复否决同一候选、关闭已关闭的备注回 200 且不改动。整个前缀经类型化 adapter 登记，识别用例的拒绝到状态码、`code` 与文案键的映射只在 `identificationRefusals` 一张表里。
- 资料库浏览 `GET /api/series/search?identification=<状态>` 读同一状态视图，可与其它条件组合；普通账号带这个参数回 403 `admin_required`，取值不是 `identification.Statuses` 之一回 400 `invalid_query`。

核对入口：`bootstrap` 的 `TestPendingListAndDecisionsNeedAnAdministrator`、`TestAgentDisputesAPersonsIdentificationForTheOwnerToRecheck`、`TestRunListingFollowsEachRunsCapability`、`TestLibraryBrowsingFiltersByIdentificationStatus`、`TestInspectionNeedsOnlyReadAndGrantsNoWrite`、`TestAgentSubmitsVerdictsSeriesBySeries`、`TestIdentificationImagesLeaveOutWholeImagesBeyondTheResultBudget`、`TestIdentificationRefusalsReadInTheInterfaceLanguage`、`TestIdentificationRoutesRefuseMalformedRequestsAlike`。

## 受限补充和操作历史

MCP 的作者校正、封面改善、作品群关系写入、操作查询/按系列分页与撤销工具直接委托 `enrichment.Service`（撤换与改正经识别模块在同一事务里调用它），身份来自认证凭据，不接受调用者自报。工具声明只读或幂等提示，但最终以事务授权和持久重放结果为准。管理员网页 `GET /api/mcp/operations`、`GET /api/mcp/operations/{operationId}`、`POST /api/mcp/operations/{operationId}/undo` 复用网页认证和 CSRF，命令携带 request_key；普通用户不可管理或撤销。网页的拒绝按 `metadataOperationRefusals`：操作不存在与够不着读来相同，都是 403 `metadata_operation_denied`；请求键无效或已用于别的操作是 400 `metadata_operation_invalid`；`limit`（1 到 50）、`before`、`series_id` 给得不对按查询参数的规则答 `invalid_query`。审计、响应预算、预期值与回滚契约归 `mm-application`。


封面改善的页选择与故障一致性归 mm-application，收据复用同一管理历史/Undo，不接受任意 URL 或路径。原 cover 路由支持已提交的虚拟材料键；原 thumbnail 路由须检查当前书或持久保留引用后读取材料私有根。普通缩略图文件使用 os.Root 约束在普通缓存根，保留内容与条件请求语义；未提交虚拟键、Windows 大小写/尾点等实体目录别名均不能公开准备材料。

作者校正复用同一操作查询/撤销路径；`corrections` 使用精确 from/to name、role 与短 reason，不接受自由作者事实。收据 before/after 返回作者组，协议层不执行共享身份重命名。系列内例外、当前事务保护和字段补空限制归 `mm-application`。

曾裁决过旧提案的收据仍带 adjudication.status/accepted，区分全部拒绝、部分接受仍 pending 与 supplemented_closed；没有命令再产生它。

## 撤销材料清理入口

`library_cleanup_metadata_operation` 映射有界单项 Cleanup，`library_start_metadata_cleanup` 映射显式同库列表的共享异步运行，`library_get_metadata_cleanup(request_key)` 读取本凭据持久结果。独立 cleanup 权限不隐含 metadata_write/read，运行 Get/Wait/Cancel 和列表仍按原归属及该运行 cleanup 能力检查。工具不管理或扩大凭据。同步单项合并真实入口取消；异步接纳后断连不取消。幂等、partial/pending 与恢复损失规则归 mm-application。

管理员网页 `POST /api/mcp/operations/{operationId}/cleanup` 与 `GET /api/mcp/cleanups/{cleanupId}` 保留原 Cookie、CSRF（写命令）、当前角色和改密守卫，响应 no-store，拒绝与操作历史共用 `metadataOperationRefusals`。不增加逐批确认参数。操作投影 undo_unavailable/cleaned_by 明示快照已裁剪，不能把 cleaned outcome 或失败/缺失文件翻译成安全 Undo 成功。

管理员 GET cleanup 响应可为本人原网页 pending 请求返回 `retry_request_key`，供同一 operation 的原 POST 同键续办；不返回其他执行者的 retry identity，不绕过当前库/凭据/capability 或管理员守卫。前端根据 cleaned_by 查询，不以 Undo unavailable 推断回收完成。
