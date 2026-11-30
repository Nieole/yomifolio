# 原生客户端评估：本仓库一侧的事实（服务端契约、重写面、前端债务）

调研日期 2026-11-30，基于 `main` 的 `4dc915eb`。只读了源码、ADR、规格、`.scratch/` 票与验收记录、`CHANGELOG.md`、git 历史。按要求没有跑构建、测试或 `npm build`；`web/dist` 的数字来自现有产物上的 `ls`/`stat`/`gzip -c`，产物构建时间 2026-11-30 02:35，晚于最后一次 `web/` 提交 `37130344`。mygo 本身不在本文范围内。

## 结论摘要

1. **服务端现在就能给第二个客户端用，但 `/api` 是内部契约。** 任何 HTTP 客户端都能走 `/api` 的 Cookie 会话加 `X-CSRF-Token`，没有只有浏览器才做得到的环节。偏阅读的客户端还可以用 `/api/mihon/v1`：它有版本号，用 Basic 鉴权，带页级同步。问题在 `/api` 本身：它跟着内嵌前端一起发布，没有版本；251 处 JSON 响应里有 119 处是 map 字面量；`cmd/tsgen` 只生成 76 个类型，目录和阅读主干的类型靠手写 TS 镜像维持。
2. **业务规则基本已经在服务端**（阅读位置与同步裁决、搜索排名与游标、识别、实况汇总）。第二个客户端要重写的是客户端这一侧的协调：会话/SSE 与补拉、请求竞态、阅读器的预取与进度上报、离线队列与归属、搜索会话，以及 i18n（2×2618 行词条），再加上约 24k 行视图。
3. **已记录的前端债务以 (b) 为主**，即我们自己的状态协调和契约漂移。其次是 (a)/(c) 浏览器平台问题（IME、视口、安全上下文、dialog 层叠），这一类大多已在 v1.13.0 修掉。只有 (a)、(c) 有可能靠换技术栈消失，而它们在数量和近期热度上都不是大头。
4. **没有找到**把卡顿、首屏慢、内存高、长列表或翻页延迟归因于 React 或浏览器的记录。已记录的性能问题出在服务端图片处理、我们自己的设计（全屏模糊）和缓存身份 bug 上。另有一处新发现：首屏 596 kB JS 里有 211 kB 是只给阅读器用的 Comimi chunk，分包原因是推断。
5. **推断：** 只要 iPad 还走浏览器（ADR-0018 明确保留 iPadOS 16），原生客户端就只能与浏览器端并存。这样前端的 (b)(c) 债一笔都不会少，反而多出一份界面，`/api` 也得升级成需要版本化的公共契约。

---

## 1. 现有客户端契约

### 1.1 接口面分类

生产代码里大约有 280 条路由（统计 `internal/api` 非测试文件中 `r.Get/Post/Put/Patch/Delete/Handle` 的调用，另有 `cmd/server/main.go` 的 `/api/health` 与静态兜底）。挂载入口是 `Host.SetupRoutes`（`internal/api/host_routes.go`）、`SetupOPDSRoutes`、`SetupKOReaderRoutes`（`cmd/server/main.go` 调用）。

| 类 | 前缀 / 代表路由 | 归属适配器（符号） | 鉴权 |
|---|---|---|---|
| 账户与会话 | `/api/auth/{status,setup,login,logout,me,change-password}`、`/api/users*` | `administrationHTTP.mount`（`administration_routes.go`） | 公开端点 + Cookie；`/api/users` 管理员 |
| 阅读（读者视图） | `/api/series/{libraryId}`、`/series/info/{id}`、`/series/{id}/context`、`/books/{seriesId}`、`/book-info/{id}`、`/book-next`/`book-prev`、`/books/{id}/progress`、`/books/bulk-progress/sync`、`/reading-time`、`/bookmarks`、`/series/{id}/review`、`/search`、`/stats/*`、`/recommendations` | `ReaderHTTP.setupRootRoutes/setupSeriesRoutes/setupBooksRoutes`（`reader_routes.go`） | Cookie；普通用户可读，只能写本人阅读状态（`isRegularWritablePath`） |
| 内容与媒体 | `/api/pages/{bookId}`、`/api/pages/{bookId}/{n}`、`/api/covers/{bookId}`、`/api/thumbnails/*`、`/api/books/{id}/file` | `contentHTTP`（`image_controller.go`） | Cookie |
| 编排 | `/api/collections*`、`/collection-views*`、`/smart-filters*`、`/reading-lists*`、`/relations*`、`/series/{id}/franchise`、`/metadata/reviews*`、`/ai-grouping/reviews*`、`/reviews/inbox*` | `organizationHTTP`（`organization_http.go`） | Cookie；写入要求管理员 |
| 资料库、扫描、迁移、外部库、维护、任务/运行 | `/api/libraries*`、`/relocation-*`、`/external-libraries/session*`、`/system/tasks*`、`/system/runs/*`、`/system/rebuild-*`、`/system/page-cache`、`/system/storage-io` | `Host.families`（`host_routes.go`） | 管理员（`isAdminOnlyPath`） |
| 管理与配置 | `/api/system/{config,capabilities,client-connections,logs,koreader*,performance,test-llm}`、`/health/report`、`/browse-dirs`、`/mcp/{operations,credentials,cleanups}` | `administrationHTTP.mount` | 管理员 |
| 系列识别 | `/api/identification/*`（13 条） | `identification_http.go` | 管理员（读取也是） |
| 元数据供应商 | `/api/metadata/{search,providers}`、`/series/{id}/scrape*` | `c.providers` | Cookie / 管理员 |
| 实时 | `GET /api/events` | `sseBroker.serveEvents` | Cookie |
| 阅读协议 | `/api/mihon/v1/*`（22 条）、`/opds/v1.2/*`（17 条）、`/koreader/*`（7 条设备端点） | `ReaderHTTP.setupMihonRoutes`、`SetupOPDSRoutes`、`administrationHTTP.SetupKOReaderRoutes` | Basic / Basic / KOReader 设备头 |
| Agent | `/mcp` | `Host.mcp`（`mcp.go`） | Bearer（静态委托凭据） |

### 1.2 鉴权：四套互不复用的机制

- **`/api`：服务端会话 Cookie 加同步器式 CSRF 令牌。** 见 `auth_controller.go` 文件头、`authGate`、`startSession`、`authorize`。登录（`POST /api/auth/login`）下发 `yomifolio_session`（HttpOnly、SameSite=Lax，Secure 由 `sessionCookieSecure` 判定），响应体返回 `csrf_token`；`GET /api/auth/status` 和 `/api/auth/me` 也能重新取到它。所有 POST/PUT/PATCH/DELETE 都要带 `X-CSRF-Token`，唯一例外是 `/reading-time`（`isCsrfExempt`，为 `navigator.sendBeacon` 开的口子）。会话 30 天，滑动续期（`sessionTTL`、`sessionTouchAfter`）。强制改密在服务端执行，对非浏览器客户端同样生效（`isPasswordChangeAllowedPath`）。
- **`/api` 没有 bearer token 或 API key。** `cmd/server/main.go` 里 CORS 段的注释还写着「令牌走 X-API-Token/Authorization 头」，但同文件另一处注释写明「共享令牌鉴权已退役」，代码里也找不到任何校验 `X-API-Token` 的地方，所以前一处注释是过时的。
- **非浏览器客户端能不能干净地用：能。** 带 cookie jar 的 HTTP 客户端照着「login → 存 Cookie 与 `csrf_token` → 改写请求带头」走即可。`api.SPEC` 明说 must_change_password 必须在服务端校验，就是为了防 curl 这类非浏览器客户端绕过。剩下几处要注意：首启前所有非公开端点都回 401（`authGate`）；错误文案只有一部分本地化（`apiMessages` 约 99 个键，用 `X-App-Locale`/`Accept-Language` 选语言，见 `requestLocale`），其余是硬编码英文，比如 `"Invalid book ID"`。
- **阅读协议（Mihon、OPDS）用站点账户的 HTTP Basic。** 见 `requireBasicAuth`：失败限流按 IP、设备、账号分格，Basic 缓存在 `authState`。`authGate` 整体放行 `/api/mihon/` 前缀，由 Basic 接管。资源链接（封面、缩略图、整卷）在协议子树里各挂了一份，原因是 `/api` 只认 Cookie（见 `setupMihonRoutes`、`SetupOPDSRoutes` 的注释）。
- **KOReader 用独立的设备账号**，鉴权头是 `x-auth-user`/`x-auth-key`（`koreaderAuth`），设备账号须先归属到站点用户（GLOSSARY「KOReader 设备账号」）。
- **MCP 用 Bearer 静态委托凭据**（`mcp.go`，`delegated.Service.Authenticate`）。每次请求都重新认证，工具调用还会按对象重查能力。它不接受 Cookie，必须匹配 `mcp.public_url` 的 authority（`api.SPEC`「MCP 与凭据管理」、ADR-0016）。

### 1.3 实时通道：只有一条 SSE，没有 WebSocket

- `GET /api/events`（`sseBroker.serveHTTP`）。帧格式是只写 `data:` 行的字符串协议，不用 SSE 的 `event:` 字段：
  - `refresh`：不带作用域的藏书刷新，所有订阅者都收到（`effects.Publish("refresh")` 在 `bootstrap.go`、`runtime.go`、`diskjobs.go`、`intelligence.go` 等多处发出）；
  - `run_snapshot:{json}` / `run_live:{json}`：只发给管理员（`sseEvent.adminOnly`），载荷是生成契约 `RunPush`，靠 `prev` 串成投递链（`taskEngine.push`、`linkPush`）；
  - `refresh_thumbnails`：服务端会发（`maintenance/jobs.go`、`scanning/covers.go`），但前端没有任何消费者。
  - 心跳是每 25 秒一行 `: ping`，`retry: 5000`；停机时先断开 SSE（`closeClients`，GLOSSARY「请求排空」）。
- 前端：`ApplicationSessionProvider` 在每个身份作用域里只开一条连接；`useEventStream` 在连接 CLOSED 后按指数退避重连；`trackRunPush`（`utils/runPush.ts`）按 `prev` 判断缺口，发现缺口就让消费者整份补拉（`useSessionRecovery`）。服务端的 `refresh` 不带作用域，前端只能 `invalidateLibrary()` 全量失效。作用域化的失效键只在本地写入后才用得上。
- 轮询：任务中心另有 60s 轮询兜底（`.scratch/GAPS.md`「实况帧的取数没有世代号」）。迁移弹窗约 1s 轮询（`.scratch/relocation-gpu/README.md`）。
- 非浏览器客户端可以直接用：SSE 走 Cookie 鉴权，普通 HTTP 长连接即可，帧格式是纯文本加 JSON。

### 1.4 书页图片怎么下发

- **页清单**：`GET /api/pages/{bookId}`（`contentHTTP.getPagesByBook`）返回 `[{number, url}]`，页码从 1 开始。**`url` 字段指向不存在的路由** `/api/books/page/{id}/{n}`；前端不用这个字段，自己拼 `/api/pages/{id}/{n}`（`usePageImageCache.getImageUrlForBook`）。清单里**没有页宽高**，但前端手写类型 `Page`（`pages/book-reader/types.ts`）声明了 `width/height`，属于契约漂移（见 §4）。
- **单页**：`GET /api/pages/{bookId}/{n}`（`servePageImageByNumber`）的查询参数有 `w`、`h`、`fit=inside`、`format`（`png`/`webp`/`avif`，其余按 jpeg）、`q`、`filter`（重采样核，或 `waifu2x`/`realcugan` 这类 AI 放大）、`auto_crop` 和 `w2x_*`。`bookcontent.PageOptions` → `images` 处理器负责转码和缩放。尺寸按 256 档向上取整，单边上限 3072（`images.SnapTargetDimension`、`ReaderSizeStep`、`MaxReaderDimension`），前端在 `readerImageSizing.ts` 里镜像了同一套档位。没有加工参数时原字节透传；归档里的原图可以是 jpg/png/webp/avif（`parser/zip.go`、`rar.go`），所以客户端如果不请求 `format=jpeg|png`，就得自己能解 WebP 和 AVIF。
- **缓存**：响应带弱 `ETag: W/"<version>"` 和 `Cache-Control: private, max-age=0, must-revalidate`（`pageImageCacheControl`），收到 `If-None-Match` 时能短路返回 304（`PageOptions.KnownVersion`）。服务端有内存 LRU 和带预算的磁盘加工缓存（`enforcePageCacheBudget`）。加工失败回退时带 `X-Image-Fallback`。
- **Range**：页图不支持，整段发出并带 `Content-Length`。整卷下载 `/api/books/{id}/file`（`serveBookFile`）和缩略图（`serveThumbnailImage`）走 `http.ServeContent`，支持 Range 和条件请求。
- **封面与缩略图**：都是静态文件，格式由 `scanner.thumbnail_format` 决定（默认 webp，可选 avif、jpg；`config.go`），带 ETag，不做转码。
- **优先级**：前台取页走 `guardBookRead`，不算磁盘作业，优先于一切后台作业（GLOSSARY「磁盘作业」「存储令牌」）。
- Mihon 和 OPDS 复用同一套处理器（`setupMihonRoutes` 中的 `c.servePageImage`、`opdsStreamPageImage`）。

### 1.5 `cmd/tsgen` 的覆盖面与其余部分的一致性

- `cmd/tsgen` 的 `targets` 共 76 个类型，生成到 `web/src/api/generated.ts`，CI 校验漂移（AGENTS.md、`scripts/check.sh` 的 tsgen 步骤）。覆盖的范围是：运行/任务（`RunSnapshot`、`RunPush`、`RunLive*`、`TaskSummary`、`RunEvent*`、`RunSample*`）、全局搜索（`SearchResult/Hit/HitFields`）、配置发布与校验（`configuration.Publication`、`config.ValidationResult`、`FieldEffect`、`SystemCapabilitiesResponse`）、迁移（`Relocation*`）、识别（`identification.*` 22 个）、MCP 操作与凭据（`enrichment.*`、`delegated.*`）、`StorageFailureResponse`。
- **没覆盖的是读者每天用的主干**：资料库、系列列表与详情（`SeriesContextResponse`）、书（直接用 sqlc 行 `database.Book`，`readerBookResponse` 把 `reading.BookView` 回填成它，连文件哈希、指纹等列一起下发）、页清单、进度与批量同步、书签、统计与仪表盘、推荐、合集、智能书架、阅读清单、关系与作品群、提案审核、AI 分组审核、标签/作者、账户、KOReader 管理和日志。
- 这些部分的一致性靠三样东西维持：页面或功能目录下手写的 `types.ts`（约 758 行，`features/*/types.ts`、`pages/*/types.ts`）；`web/src/api/contracts.ts` 里集中定义的 `sql.Null*` JSON 镜像（`{String, Valid}` 这种形状直接进了线上契约）；前端 `fetchStub` 测试对 URL、请求体的断言，加上 Go 侧 handler 测试。两边之间**没有自动交叉校验**。已有的漂移证据：`1f1a551b`（M47，`TaskStatus.paused_at` 漏字段，之后才引入 tsgen `17ec290f`）、上面的页清单 `url`/`width/height`。
- 响应形状：`internal/api` 非测试代码里有 251 处 `jsonResponse(w, …)`，其中 **119 处直接传 `map[...]` 字面量**，还有 17 个类型是函数内的局部 struct（例如 `getPagesByBook` 里的 `PageResponse`）。这两类在 Go 侧都没有可复用的具名类型。
- **`/api` 没有版本号**，也没有给非管理员看的能力或版本探测端点（`/api/system/capabilities` 只对管理员，内容是配置选项）。删字段时只在 CHANGELOG 提醒一句，例如 v1.6.3「任务键退回日志，接口上不再有它」，原文是「直接读这份 JSON 的脚本要改」。对照之下，Mihon 有 `GET /capabilities`（`sync_revision: 1`），OPDS 路径固定为 v1.2。

### 1.6 Go 的 internal 规则：能 import，但代价很大

- 按 Go 的 internal 规则，`yomifolio/internal/...` 可以被模块 `yomifolio` 里任何包导入，所以**同一 module 里的新客户端**（比如放在 `cmd/<client>`）**语法上可以直接 import `internal/api`**。如果原生客户端是独立 module（单独的 `go.mod`，像 `extensions/mihon` 那样单独构建），就完全不能导入。
- 实际代价：`go list -deps ./internal/api` 会拉进 46 个本仓库包，也就是整个服务端，外加 `modernc.org/sqlite`、`github.com/chai2010/webp`（cgo：`capi.go`、`cgo.go`、`webp_decode.go`）、`gen2brain/avif` 和 `wazero`、MCP SDK、`rardecode`、chi。单是 `internal/database` 就会拉进 sqlite。服务端发布本身就要 `CGO_ENABLED=1`（`build.sh`）。
- 可以复用的类型分散在 `api`、`application/identification`、`application/enrichment`、`application/delegated`、`config`、`metadata`、`seriesmeta` 等包里，每个包都带着重依赖。书和系列这类主干响应是 `database.*` sqlc 行。**推断：** 要让 Go 客户端真正复用响应结构，得先把契约类型抽到一个无依赖的叶子包里（tsgen 的 `targets` 正好是现成清单），再把 map 字面量响应具名化。这是服务端要先做的工作。

---

## 2. 已有的非浏览器客户端

| 客户端 | 走的接口 | 鉴权 | 说明 |
|---|---|---|---|
| Mihon 配套源（`extensions/mihon`，Kotlin） | `/api/mihon/v1` 下的目录、搜索、合集/智能书架/阅读清单、系列详情、书列表、页清单、页图、封面/缩略图、整卷下载 | 站点账户 HTTP Basic，每个槽位一个独立 HTTP 客户端，不共享 Cookie（`extensions/mihon/SPEC.md`「身份与连接」） | 服务端已有页级同步协议（`GET/POST /books/{id}/progress`，带 `fact_id`、`occurred_at`、`outcome`、`authoritative`，以及 `/time` 时钟锚、`/capabilities`；`api.SPEC`「Mihon 页级同步契约」），但**扩展源码里没有调用它们**（`extensions/mihon/src` 中无 progress/time/capabilities），原因是官方 Mihon 源接口拿不到真实翻页事件（`.scratch/mihon-extension/api-audit.md` P0、`mm-mihon-extension`「同步与验收边界」） |
| OPDS 阅读器（第三方） | `/opds/v1.2`，含 OPDS-PSE 页流 `books/{id}/pages/{n}`、整卷、封面 | 站点账户 HTTP Basic | 协议开关见 `requireProtocolEnabled("opds")` |
| KOReader | `/koreader/{users/create,users/auth,syncs/progress}`（路径可配置，见 `KOReader.BasePath`） | 设备账号 `x-auth-user`/`x-auth-key` | 按指纹匹配书（GLOSSARY「指纹」「设备文档键」「未匹配」）；只同步进度，不取内容 |
| MCP agent（含 `cmd/mcp-proxy` stdio 代理） | `/mcp`，stateless Streamable HTTP，`listingCapability` 登记的工具 | Bearer 静态凭据，按能力过滤（read / metadata_write / cleanup） | 面向元数据整理，不提供阅读进度、整书下载或路径读取（`api.SPEC`） |

**由此能看出服务端对「再来一个客户端」准备到什么程度：**
- **阅读这一块准备得最好的是 Mihon v1。** 它有固定前缀和版本、Basic 鉴权、分页契约，资源链接留在协议子树里，同步语义也定义清楚了（事实 ID 去重、服务端时钟锚、未来 5 分钟拒绝）。但它没有书签、阅读时长、全局书/系列混排搜索（只有系列 `q`）、统计、推荐，也没有任何管理功能。
- **其余功能只能走 `/api`**，即 Cookie 加 CSRF 的内部契约（§1.5）。
- **四种认证互不复用**，这是刻意的设计（`api.SPEC`「责任与入口」、`architecture.md`「现有网页、OPDS、Mihon 与 KOReader 的认证入口不复用 MCP Bearer」）。新客户端要么用 `/api` 的 Cookie 加 CSRF，要么就得新设计一种鉴权。

---

## 3. 第二个客户端必须重写的逻辑

前端现状：非测试 TS/TSX 共 43,452 行，测试 22,143 行。其中 `pages/` 与 `components/` 下 `.tsx` 约 24.2k 行，`.ts` 约 6.3k 行；两个语言文件各 2,618 行。生产代码里有 71 个文件直接调用 `fetch`，引用了约 106 个不同的 `/api/...` 路径前缀。按 web-platform 的规格，前端刻意不设统一的 API 客户端（`.scratch/web-platform/spec.md`「HTTP：在调用处直接用 fetch」），所以**没有一个现成的 API 层可以对照移植**。下面的行数只表示相对规模，换语言后不能直接对应。

| 模块 | 必须重写（客户端规则与协调） | 可从服务端取（服务端已有，或前端在重复服务端规则） | 纯视图 |
|---|---|---|---|
| 会话与连接 `web/src/session/`（238 行）+ `utils/runPush.ts`、`runLive.ts` + `features/task-observation`（484 行） | SSE 解码、CLOSED 后退避重连、按身份/角色开关连接、投递链缺口检测后整份补拉、`refresh` 到失效水位的映射（`ApplicationSessionProvider`、`useEventStream`、`trackRunPush`） | 实况汇总以服务端 `RunLiveSummary` 为准（GLOSSARY「实况汇总」），不在客户端自己算 | 任务气泡、任务中心卡片 |
| 认证 `auth/`（335 行）+ `pages/auth`（328 行） | 登录、首启 setup、强制改密、CSRF 令牌保存、401 统一处理；离线放行只在「后端不可达」时成立（`offlineAccess.ts`、`mm-web-reader`「离线归属与授权边界」） | 角色与权限的最终裁决在服务端（`authorize`） | 登录、首启页面 |
| 功能投影 `web/src/features/`（约 4.4k 行） | 配置草稿分区与 `If-Match` 发布版本冲突（`settings-editor`、`koreader-settings`）；外部库传输会话；离线书架；识别的「409 后重读」 | 识别状态、证据包、裁决结果都是服务端的权威投影（`identification.*`）；`features/identification/sources.ts` 镜像了服务端的来源目录（`/api/metadata/providers` 已能提供） | 各功能面板 |
| 阅读器 `pages/book-reader/`（`.ts` 2.3k 行、`.tsx` 1.8k 行）+ `BookReader.tsx`（356 行）+ 主题（396 行） | 按书缓存页图和清单、切书后丢弃迟到回调（`usePageImageCache.getBookCache`、`useReaderBookData`）；预取窗口：当前页加 N 页，剩余不足时预取下一本开头（`useReaderProgressPipeline`）；进度上报 1s 节流，双页模式报跨页里靠后的那页（`reportedProgressPage`）；阅读时长只计可见且活跃的时段（`useReaderReadingTime`，用 beacon，原生端可以改成普通带 CSRF 的 POST）；书签；目标尺寸档位（`readerImageSizing.ts`，须与服务端 `SnapTargetDimension` 一致）；翻页、缩放、拖动的手势数学 | 位置、读态、回退、陈旧裁决、最近阅读时间（`reading.RecordPosition`、ADR-0010、`mm-reading`）；上一本/下一本（`/api/book-next`、`/book-prev`）；继续阅读（`/series/{id}/continue`）；页图缩放、转码、AI 放大全在服务端 | 翻页/条漫渲染（`PagedReader`、`WebtoonReader`，条漫用 react-virtuoso）、Comimi 主题、设置抽屉、顶栏 |
| 离线 `features/offline/`（977 行）+ `OfflineShelf.tsx`（364 行）+ `public/sw.js` | 本机字节存储、下载令牌与收尾核验、待回传队列（`fact_id` 加原发生时间）、换人或显式登出时的清理顺序、会话过期不删数据（`mm-web-reader`「责任与生命周期」）。**这些规则只写在前端规格里，服务端没有对应实现** | 同步冲突裁决在服务端（`/api/books/bulk-progress/sync`，`reading.SyncPositions`） | 离线书架页 |
| 搜索 `components/layout/useGlobalSearch.ts`（114 行）+ `SearchModal.tsx`（201 行） | 约 300ms 防抖、按代际隔离迟到响应、游标追加、遇到 `invalid_search_cursor` 显式重新搜索（`mm-web-search`） | 匹配、排名、去重、游标都在服务端（`mm-catalogsearch`，生成契约 `SearchResult`） | 结果列表 |
| i18n `web/src/i18n/`（5.7k 行） | 全部界面文案（两个语言各 2,618 行）、复数规则（`Intl.PluralRules`）、任务阶段与状态码到文案的映射（`i18n/task.ts`、`status.ts`）、相对时间 | 服务端只本地化了少量错误（`apiMessages`），任务事件给的是码不是文案 | 无 |
| 系列详情与资料库（`pages/series-detail` 5.3k 行，`pages/library` 4.4k 行） | 筛选与选择状态、智能视图草稿、换选中项后的取数代际（`useLatestRequest`）、编辑时版本回验 | 前端**重复实现了**分卷分组、排序与卷内已读页（`useSeriesVolumes` + `utils/ordinal.ts`），服务端 `SeriesContextResponse.Volumes`（`seriescontext.Volumes`、`booksort`）已经提供；书的完成判定 `reading/bookState.ts` 重复了服务端读态；智能视图记录的形状转换 `smartFilterNormalize.ts`（服务端另有 `normalizeSmartFilter`，是否重复同一条规则未逐项核对）；`metadataReviewBulk.ts` 只是对服务端返回的结果桶计数 | 卡片、网格、侧栏、编辑弹窗 |

**合计（推断）：**
- **必须重写的客户端规则**集中在会话/SSE、阅读器预取与上报、离线、搜索会话、配置草稿这五处，按现有代码量约 5–7k 行逻辑。
- **i18n 词条**约 5k 行，可以机械转换。
- **视图层**约 24k 行 TSX，要完全重写。原生端没有 DOM、Tailwind、Comimi、xyflow 和 virtuoso 可用。
- **业务裁决（真正的规则）基本已在服务端**，前端只有上表「可从服务端取」那一列里的少量重复。第二个客户端不该再抄一遍，应改读服务端字段。

---

## 4. 前端历史债务清单

根因标注：**(a)** React/浏览器运行时本身，**(b)** 我们自己的模块结构或状态协调，**(c)** 浏览器兼容下限（ADR-0018），**(d)** 产品或领域问题。一条有多个根因时按主次写。提交短哈希取自 `git log -- web/src`。

| # | 问题 | 证据 | 根因 |
|---|---|---|---|
| 1 | 迟到响应覆盖新视图、串数据（切系列、切清单、切库、并发刮削、任务与日志搜索、实况取数） | `90cbe477`（提交说明原话：「这个形状散落在十几处、每处各自手写世代号」）、`dc0766ff`、`44777e33`、`44ceb276`、`1c13dd38`、`944fbb74`；`hooks/useLatestRequest.ts`；`.scratch/GAPS.md`「实况帧的取数没有世代号」 | **(b)** 没有共享的查询层（`package.json` 里没有任何数据获取库），每个功能自己写取数 |
| 2 | 后台刷新冲掉未保存草稿；无限滚动刷新覆盖已累积页；游标停在当前页；改排序带着旧游标 | `23feeb90`、`d140687b`、`7cdd1a1d`、`4339d331`、`3c774ad0`、`9f1ab090` | **(b)** |
| 3 | 连接、刷新和运行观测挂在导航壳里；EventSource 在 401/502 后进入 CLOSED、永久不重连 | `.scratch/architecture-deepening/spec.md` Problem Statement 与 US 71–89、票 `issues/14-application-session-refresh.md`；`1104cc83`（批次 G 第 2 条） | **(b)** 为主；CLOSED 后不再自愈是 EventSource 的规范行为 **(a)** |
| 4 | 侧栏任务气泡丢帧后无法自己纠正 | `.scratch/GAPS.md`「侧栏任务气泡丢帧之后自己纠正不了」（缺少按任务整份重拉的端点） | **(b)** + 服务端契约缺口 |
| 5 | 手写的契约类型与 Go 结构漂移 | `1f1a551b`（`paused_at` 漏字段）；`Page.width/height` 服务端不发；`getPagesByBook` 的 `url` 指向不存在的路由；`.scratch/architecture-refinement/audit.md`「查询与契约」 | **(b)**（tsgen 只覆盖 76 个类型） |
| 6 | 前端复刻服务端规则 | `audit.md`「前端裁决投影 AIGroupingReviews.settledReviewStatus 复刻后端收尾规则」（现已移除，ADR-0014「AI 审核裁决由后端返回权威结果」）；仍在的：`useSeriesVolumes`/`ordinal.ts`、`bookState.ts`、`sources.ts`、`readerImageSizing.ts` | **(b)**，违反了 `architecture.md`「浏览器边界：不把后端事实搬成第二份规则」 |
| 7 | 配置和编辑模型是大对象，分区保存时顺手提交了其他分区的草稿 | `audit.md`「SettingsProvider 共装配多类功能；SeriesEditForm 使用 Partial<Series>」；`3c774ad0`、`ea8ad027`、`9f1ab090` | **(b)** |
| 8 | 普通用户看到点了必定失败的管理按钮，缺路由守卫 | `10a091f7`、`63dd7d91`、`9c4d72ef` | **(b)**（服务端始终兜底） |
| 9 | 离线归属：会话过期删掉离线书，换人后有残留，下载收尾复活旧索引，离线补传漏带 CSRF | `55a12e0e`、`813bda92`、`ae548ca9`、`fee364c6`、`4b6ac36e`、`1104cc83` 第 1 条；`audit.md`「AuthProvider 依赖 pages/book-reader/offlineReader」 | **(b)** 为主；浏览器存储（Cache API 加 localStorage）没有事务、要手工维护 owner 标记，算 **(a)** 的部分 |
| 10 | 局域网 HTTP 下离线阅读、PWA、剪贴板、`crypto.randomUUID` 不可用 | `supportsOfflineReaderCache`；`f0e1c870`、`8e2ac561`；`.scratch/web-platform/issues/03`、`07`；web-platform 规格「局域网明文 HTTP」 | **(a)** 浏览器安全上下文模型 |
| 11 | 拼音输入法组字时回车、逗号、Esc 被当成提交 | `60d82529`、`cf537092`；`web-platform/issues/02`、`acceptance-02.md` | **(a)** 浏览器键盘与组字事件模型（推断：任何自己处理按键的 UI 都得面对 IME） |
| 12 | 手机上 `100vh` 被工具栏遮挡、两层滚动、禁止缩放 | `9463828d`、`950eef03`；`web-platform/issues/04` | **(a)** 移动浏览器视口，加上 **(b)** 我们自己写了 `user-scalable=no` |
| 13 | 手写弹窗的焦点陷阱和层叠出问题，toast 被弹窗盖住，点遮罩从来没关过弹窗 | `web-platform/issues/08`、`09`、`10`，`acceptance-09.md`；`3e57959b`、`aa7c7cc8`、`5e6303f4` | **(c)**：Popover API、锚点定位、`<dialog closedby>` 都高于下限（ADR-0018 Consequences），加上 **(b)** 手写实现 |
| 14 | 小屏上菜单被裁切、按钮被挤出容器 | CHANGELOG v1.9.1、v1.9.2；`21b68286`、`53bfac9e`、`ce03370c`、`e2464021`；`web/SPEC.md`「视口内可达性」 | **(b)** 布局为主，**(c)** 用不了 CSS 锚点定位 |
| 15 | 超时和断网时显示英文传输层报错；axios 只用了一小部分 | `web-platform/issues/11`–`18`，`acceptance-18.md` | **(b)** 依赖选择 |
| 16 | 迁移弹窗开着时 GPU 占用 70–80% | CHANGELOG v1.7.1；`.scratch/relocation-gpu/README.md`；`876bfc34`、`276e95d2` | **(a)** 浏览器合成全视口 `backdrop-filter` 的成本，由 **(b)** 全屏模糊加持续动画的设计触发 |
| 17 | 转屏或拖窗口后当前页永久转圈 | CHANGELOG v1.6.1；`e6c4f393` | **(b)** 缓存身份没跟请求地址对齐，作废又挂在一条与预热抢跑的 effect 上（React effect 的注册顺序是诱因） |
| 18 | 阅读器滤镜从不下发目标尺寸，服务端白做一次解码加重编码 | CHANGELOG v1.6.0「阅读器里选 Lanczos3…CPU 却白付」 | **(b)** 前后端契约 |
| 19 | 分包不当导致 `forwardRef` 白屏；部署后旧壳请求已删的 chunk，404 白屏 | `web/vite.config.ts` 的 `manualChunks` 注释；`web/public/register-sw.js` 注释 | **(a)** SPA 加构建工具链和 Service Worker 缓存，加上 **(b)** 配置 |
| 20 | 前端测试在负载下偶发失败或整包超时 | `CODING_STANDARDS.md`「测试的等待」；`4814e98f`（`--stress` 档）、`aba6416d`；`search-experience/issues/01` 的 Answer | **(b)** 测试里的等待写法，加上 **(a)** React `act` 外揭示懒加载内容有 300ms 节流、jsdom 每轮重算无障碍树 |
| 21 | 英文复数、中文词表、领域用词 | `a18b0b0b`、`814f2c55`、`168d39ed`、`29688514` | **(d)**（任何客户端都要做） |
| 22 | 统计和仪表盘失败时降成 0，与「无数据」分不开 | `audit.md`「查询降级语义」；`f0fdec46` | **(b)** / **(d)** |

**粗略分布（推断）：**
- 按 `git log -- web/src` 的 fix 提交标题关键字粗分（151 条，含前后端一起修的）：竞态/迟到/游标约 14 条；视口/IME/弹窗/焦点/安全上下文/模糊约 21 条；离线约 10 条；文案约 9 条；角色约 4 条。按改动热度看，`components/Layout.tsx` 91 次、`BookReader.tsx` 54 次、`pages/Home.tsx`（已删除）53 次、`pages/SeriesDetail.tsx`（已拆进 `pages/series-detail/`）52 次，都是「页面兼管连接和取数」的大文件。
- 按条目数，**(b) 明显多于 (a)/(c)**。(a)/(c) 类从 v1.13.0 那一批（web-platform 18 张票，全部 done）之后基本收口；(b) 类直到 2026-11 还在持续出现（例如 `57b798db`）。

---

## 5. 已记录的性能问题

| 记录 | 现象 | 记录的根因 | 归属 |
|---|---|---|---|
| CHANGELOG v1.7.1、`.scratch/relocation-gpu/README.md` | 现场约 50 万条目迁移检查期间，开着弹窗 GPU 70–80%，关掉 20–30%；本机复现开窗 30%，改分块后 4.25% | 全视口 4px `backdrop-filter` 叠加持续动画；改成 8×4 分块模糊后解决 | 前端渲染，(a)+(b) |
| `.scratch/web-platform/acceptance-18.md`、CHANGELOG v1.13.0 | 首屏 JS 合计 665.33 kB → 596.47 kB（gzip 198.37 → 173.67 kB） | 去掉 axios 和 date-fns | 前端体积，(b) |
| `.scratch/web-platform/issues/06` | 长合集和阅读清单的屏外封面没有懒加载 | 预防性改进，没有实测问题记录 | (b) |
| CHANGELOG v1.6.1 | 换档后当前页永久转圈 | 缓存身份或 effect 顺序（这是正确性 bug，不是速度问题） | (b) |
| CHANGELOG v1.6.0 | 选了重采样滤镜后每页多一次解码和重编码；页图性能记录：Apple M1 上 PNG 339.5ms → 23.2ms | 前端不下发尺寸，服务端做同尺寸重采样 | 服务端 CPU，契约 |
| CHANGELOG v1.5.0 | AVIF 封面一张 55 秒 | 服务端编码档位零值 | 服务端 |
| CHANGELOG（归档前滚预取那条） | 顺序读 60 页 92.6ms → 97.3ms 同量级 | 服务端 parser | 服务端 |
| `.scratch/search-experience` | 20 万本书时搜索首批或深页在 2 倍预算内 | 服务端 SQL | 服务端 |

**未找到**任何票、验收记录或 CHANGELOG 条目记过以下前端问题：交互卡顿（INP/掉帧）、首屏时间实测（LCP）、内存占用或泄漏、长列表滚动性能、客户端翻页延迟实测。阅读器用 Object URL 管理页图内存（`clearImagesInCache` 会 `revokeObjectURL`），但没有关于内存的问题记录。

**推断风险（无记录）：** 服务端的 `refresh` 不带作用域，前端只能全量失效，每次扫描完成都会让所有已挂载的目录消费者重拉一遍。

### `web/dist/assets` 构成（`ls -S` 加 `stat`，未重新构建）

全部 JS 2,032,391 字节，共 68 个文件。`dist/index.html` 的入口加 `modulepreload` 共 596,455 字节，与 acceptance-18 的 596.47 kB 一致。

| chunk | 原始字节 | 首屏 | 内容 |
|---|---:|:---:|---|
| `reactflow-*.js` | 247,260 | 否 | 关系图谱（xyflow），懒加载 |
| `comimi-*.js` | 211,374 | **是**（modulepreload，被入口、`LocaleProvider`、`AuthProvider`、`vendor` 静态 import） | 包含 Comimi 阅读主题库，也包含 React 元素运行时代码（文件开头是 `react.transitional.element` 等符号） |
| `react-core-*.js` | 206,746 | 是 | react-dom、scheduler |
| `en-US-*.js` / `zh-CN-*.js` | 176,026 / 166,239 | 按语言动态加载一份 | 界面词条；zh-CN gzip 约 47.6 kB |
| `index-*.css` | 171,113 | 是 | Tailwind 加主题；gzip 约 24 kB |
| `series-detail` / `library` / `BookReader` | 102,932 / 93,363 / 79,648 | 路由懒加载 | 页面 |
| `index-*.js`（入口） | 79,474 | 是 | 应用壳 |
| `vendor-*.js` | 76,752 | 是 | 其余第三方库 |
| `virtuoso-*.js` | 61,676 | 否 | 条漫虚拟滚动 |

**发现：** `vite.config.ts` 的本意是把 Comimi「仅给阅读器的 Comimi 主题（BookReader）」单独成 chunk、按需加载，但现有产物里 comimi chunk（211 kB，gzip 约 50 kB）就在首屏的关键路径上，占首屏 JS 的约 35%。**推断：** `manualChunks` 把 React 的部分运行时模块分进了 comimi chunk，导致入口必须静态依赖它；acceptance-18 没有指出这一点，只记录了三份构建里它「完全相同」。这是可以就地修的分包问题，与框架选择无关。

---

## 6. 结构性推论（全部为推断）

- **前提事实：**
  - ADR-0018 把下限定在 iOS 16.4，理由是「停在 iPadOS 16 的旧 iPad 至今仍是常见的阅读设备」。
  - 浏览器端承担 35 条路由，包括全部管理功能（`web/src/App.tsx`），离线阅读也靠浏览器（`mm-web-reader`）。
  - Android 阅读由 Mihon 覆盖，墨水屏由 KOReader 覆盖，第三方阅读器可以走 OPDS-PSE。
  - mygo 能否覆盖 iPadOS 和移动端，见同目录 `research-mygo.md`，本文不判断。
- **推断一：只要 iPad 或手机还走浏览器，原生客户端就是「并存」而不是「替换」。** 要做到替换，原生端得同时覆盖桌面、iPad、手机，以及管理端的 35 条路由和离线能力，而且服务端还要停止内嵌前端（`web/web.go` 的 `go:embed`、`cmd/server/main.go` 的静态兜底）。
- **推断二：并存时，前端的债不会减少。**
  - §4 里的 (b) 类住在浏览器端的模块结构里，原生端不会替浏览器端还掉。原生端还得用另一种范式把同一批协调问题再解一遍：迟到响应、投递链补拉、离线 owner、草稿与刷新的关系。
  - (c) 类只要 iPad 还用浏览器，就会一直存在。
  - (a) 类在浏览器端继续存在；原生端把它们换成工具包自己的同类问题，例如自绘 UI 下的 IME、高 DPI、无障碍。这一点由 mygo 侧调研确认。
- **推断三：并存会给服务端加一笔新债。**
  - `/api` 得从「跟着内嵌前端一起发布的内部契约」升级成两个独立部署客户端共用的公共契约。这要求：加版本号或能力探测（照 Mihon `/capabilities` 的做法）；119 处 map 字面量响应具名化；tsgen 覆盖扩到目录和阅读主干（或者换成 OpenAPI/JSON Schema 这类语言中立的产物，Go 客户端才不必导入服务端的重依赖包）；页清单的 `url` 这类死字段要修掉。
  - 删字段这种破坏性改动（v1.6.3 删了 `key`）以后就要和两个客户端的发布节奏协调。
- **推断四：「性能」这个动机目前缺证据。** 已记录的性能问题要么在服务端，要么是我们自己的设计或 bug（全屏模糊、缓存身份、首屏误带 Comimi），都能在浏览器端就地修，没有一条记录把根因写成 React 或浏览器运行时。
- **推断五：「历史债务」这个动机，主要成分是 (b)。** (b) 类的解法在 React 里也有（共享查询层、细粒度推送、服务端字段取代前端重复规则、tsgen 覆盖面），而且 ADR-0014 和 architecture-deepening 已经按这个方向在做；那份规格的 Out of Scope 写明「更换…前端框架」不在范围。换技术栈只能直接消除 (a)/(c)；(b) 能不能避免，取决于新客户端在设计上是否吸取了这些教训，与语言无关。

---

## 附：未查清或有限制的地方

- 没有运行构建、测试或浏览器剖析。comimi chunk 为什么会进首屏只确认了「被入口静态 import、文件里含 React 元素代码」，具体是哪个模块被分错了 chunk 属于推断，需要 rolldown 的分包分析来确认。
- 「每个 fix 提交属于哪一类」是按提交标题关键字粗分的，前后端一起修的提交也算在内，不是精确统计。
- 路由数（约 280）是按源码调用点数出来的，没有对运行时路由表做去重核对。
- 未核验第三方 OPDS 阅读器在 iPad 上的实际可用性。
- 没找到任何前端运行时性能的测量记录（INP、LCP、内存），所以无法排除这类问题存在，只能说没有被记录过。
