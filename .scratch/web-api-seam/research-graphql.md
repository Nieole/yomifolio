# 调研：把 GraphQL 引入为浏览器前端与 Go 后端之间 `/api` 的接口协议

调研日期 2026-11-30，仓库 `main` @ `c0e106e9`。读了架构评审报告（web 与后端对接面，候选 01–05）、`.scratch/native-client-eval/research-server-split.md`、`.scratch/web-platform/spec.md`「HTTP：在调用处直接用 `fetch`」、ADR-0014/0016/0018、`internal/api` 鉴权与响应出口源码、`cmd/tsgen`、`web/src/api/http.ts`、`web/public/sw.js`。没有构建、测试，也没有给本仓库安装依赖。

版本取自 `go list -m -json <mod>@latest`（proxy.golang.org）、模块 `.mod` 文件、`npm view` 和 GitHub API。为粗查浏览器 API，把几个客户端的 npm tarball 下载到草稿目录 grep 过，没有执行。仓库外的源码与文档链接都固定在 tag 或提交上。标「推断」的是我的推论，标「未找到」的是查过但没有一手证据。

**基线**

| 组件 | 版本 | 发布日期 | 许可 | 备注 |
|---|---|---|---|---|
| `github.com/99designs/gqlgen` | v0.17.98 | 2026-10-22 | MIT | `go 1.26.0`；默认分支最近提交 2026-10-29 |
| `github.com/vektah/gqlparser/v2` | v2.5.64 | 2026-10-22 | MIT | gqlgen 的解析与校验器 |
| `github.com/graph-gophers/graphql-go` | v1.11.2 | 2026-11-29 | BSD-2-Clause | `go 1.26.0`；11 月内连发 3 版 |
| `github.com/graphql-go/graphql` | v0.8.1 | 2023-04-10 | MIT | `go 1.13`；2026-06 的提交只补了测试 |
| `github.com/vikstrous/dataloadgen` | v0.0.10 | 2025-08-06 | MIT | gqlgen 文档推荐的 dataloader |
| `github.com/graph-gophers/dataloader/v7` | v7.2.0 | 2026-05-27 | MIT | |
| `github.com/danielgtaylor/huma/v2` | v2.41.0 | 2026-11-17 | MIT | `go 1.26.10`（高于本仓库的 `go 1.26.0`） |
| `github.com/oapi-codegen/oapi-codegen/v2` | v2.9.0 | 2026-11-21 | Apache-2.0 | |
| `github.com/ogen-go/ogen` | v1.26.0 | 2026-11-29 | Apache-2.0 | |
| `connectrpc.com/connect` | v1.21.1 | 2026-10-14 | Apache-2.0 | 只作参照 |
| `github.com/Khan/genqlient` | v0.8.1 | 2025-05-18 | MIT | Go 侧 GraphQL 客户端生成 |
| npm `graphql` | 17.1.0 | 2026-11-04 | MIT | |
| npm `@graphql-codegen/cli` / `client-preset` | 8.0.0 / 7.0.1 | 2026-11-07 / 2026-11-26 | MIT | `engines.node >=22.18.0` |
| npm `urql` / `@urql/core` | 5.0.4 / 6.0.3 | 2026-08-21 / 2026-06-22 | MIT | |
| npm `@apollo/client` | 4.3.8 | 2026-11-09 | MIT | 必需 peer：`rxjs`、`graphql` |
| npm `react-relay` / `relay-runtime` | 21.0.1 | 2026-05-27 | MIT | |
| npm `graphql-sse` | 2.6.4 | 2026-11-18 | MIT | |
| npm `openapi-typescript` | 7.13.0 | 2026-02-11 | MIT | |

规范：GraphQL [September 2025 Edition](https://spec.graphql.org/September2025/)；GraphQL over HTTP 是 [Current Working Draft](https://graphql.github.io/graphql-over-http/draft/)，没有版本号；graphql-sse 的 [PROTOCOL.md](https://github.com/enisdenjo/graphql-sse/blob/v2.6.4/PROTOCOL.md) 最后改动于 2024-03-27；OpenAPI 现行 3.1.2 和 3.2.0（均 2025-09-19 发布），另有 3.2.1（2026-09-10）。

## 结论摘要

1. **GraphQL 只对候选 1 有实质帮助，而这部分 R 用小得多的代价也能做到。** 对候选 1，schema 强制每个对外形状具名，空值是原生的可空类型，前端按操作生成类型。对候选 5 的帮助是事件可以成为具名类型。R 能以小得多的代价达到同样的「漂移在 CI 变红」。GraphQL 独有的是按字段选取、按操作生成类型和语言中立的 SDL。候选 2 在三条路线下一样，都只是让 `volumes` 进类型，前端用不用它仍要另做决定。候选 4 与协议无关。
2. **单一 `/api/graphql` 端点会让按路径授权整套失效，要在解析器层重做，而且要改成字段级。** `authorize` 对普通用户的任何 POST 都按 `isRegularWritablePath` 拒绝，用 POST 发的查询也不例外。`isAdminOnlyPath`、`isPasswordChangeAllowedPath`、`jsonResponse` 里按字段名做的宿主路径净化（`adminResponseWriter`/`redactHostPaths`）和 SSE 的 `adminOnly` 都要搬到解析器层重做。图上任何类型都可能从公开入口走到，所以只守入口不够，必须做到字段级。现有设计是「新增端点默认安全」（fail-closed），gqlgen 的 directive 是逐字段 opt-in；要保住 fail-closed，得自己写一层默认拒绝的中间件（推断）。
3. **GraphQL 只会是第二套协议，R 的工作不会消失。** 至少这些必须留在 REST：二进制端点（页图 ETag/304，封面、缩略图、整书下载的 Range，封面上传）；`/reading-time` 的 beacon；登录、首启、改密等会话端点；Service Worker 按 URL 缓存的 `/api/pages/{bookId}` 与 `/api/book-info/{bookId}`。Cache API 存不了 POST。
4. **Go 侧现实可选的只有 gqlgen，而且上生产前有几项要自己配。** gqlgen 与本仓库同为 `go 1.26.0`。graph-gophers 很活跃，但没有代码生成，HTTP 层只有一个最小的 POST 处理器。graphql-go/graphql 2023 年后没有发布，也没有类型安全，排除。gqlgen 要自己配的几项：
   - 内省默认关，这一项是安全的；
   - 只有复杂度上限，没有深度上限；
   - POST 读请求体没有上限；
   - 默认错误呈现器把 `err.Error()` 原样发给客户端；
   - SSE 订阅只实现了「每个订阅一条连接」模式。
5. **纯 `fetch` 加生成的 typed document 守得住「调用处直接写 fetch」，但对候选 4 毫无帮助。** 用 codegen 的 `documentMode: 'string'`，运行时可以不加任何库；`http.ts` 要多两个小工具：组请求体、检查 `errors`。urql、Apollo、Relay 才处理迟到响应与失效重取，代价是推翻 fetch 决定，并按官方或厂商数字新增约 10–50 kB 压缩体积。Relay 还要编译器和 Babel 插件，而 `@vitejs/plugin-react` 6 默认已不带 Babel。另外，codegen 生成的 `graphql()` 映射表不可 tree-shake，生成文件自己就写了这条警告。
6. **GraphQL 不提供错误码目录，状态码维度还会被收掉。** 规范不定义错误码，只留 `extensions`。领域拒绝会变成 HTTP 200 加 `errors[].extensions.code`；HTTP 草案建议部分成功用 294，但草案前后文自相矛盾，gqlgen 也不发 294。现有按 `status` 加 `code` 分流的 `HttpError` 一整套都要改。gqlgen 的 `SetErrorPresenter` 天然是唯一的翻译点，可 R 把 `identificationRefusals` 推广后也是一张表，而且保留状态码。错误码进 TS 类型，三条路线都得自己导出。
7. **SSE 宜留在 GraphQL 之外，只把事件目录类型化（R）。** gqlgen 的 SSE 订阅有几项硬限制：
   - 每个订阅一条 POST 连接，所以不能用 `EventSource`；
   - 没有 `Last-Event-ID`；
   - 局域网明文 HTTP 走 HTTP/1.1 时，浏览器对同一个源最多开 6 条连接。

   `prev` 投递链只能原样当成载荷字段搬过去，缺口补拉逻辑一点不少。
8. **对原生客户端：SDL 和 OpenAPI 都是语言中立的产物，tsgen 只产出 TS。** Go 侧的 GraphQL 客户端生成器 genqlient 最近一次发布是 2025-05。OpenAPI 的 Go 生成器 oapi-codegen 和 ogen 都在 11 月发了版（v2.9.0、v1.26.0），GitHub 上的最近推送是 2026-11-29 及之后。推断：如果要语言中立，O 是 R 的自然延伸。两者用同一张路由表；`go.mod` 里已有的 `github.com/google/jsonschema-go` 能从 Go 类型推出 draft 2020-12 的 JSON Schema，而 OpenAPI 3.1 的 Schema Object 就建立在 2020-12 之上。

---

## A. Go 服务端选项

### A.1 维护状态与形态

| | gqlgen | graph-gophers/graphql-go | graphql-go/graphql |
|---|---|---|---|
| 形态 | schema-first + 代码生成（`go run github.com/99designs/gqlgen generate`） | schema-first；解析器在启动时按方法集反射绑定（`MustParseSchema` 校验），无代码生成 | 运行时用 Go 代码构造类型，没有类型安全 |
| 最新发布 | v0.17.98（2026-10-22），仍是 0.x | v1.11.2（2026-11-29） | v0.8.1（2023-04-10） |
| Go 版本 | `go 1.26.0`（[.mod](https://proxy.golang.org/github.com/99designs/gqlgen/@v/v0.17.98.mod)） | `go 1.26.0`（[.mod](https://proxy.golang.org/github.com/graph-gophers/graphql-go/@v/v1.11.2.mod)） | `go 1.13` |
| 运行时引入的第三方模块 | `vektah/gqlparser/v2`（及 `agnivade/levenshtein`）、`coder/websocket`、`sosodev/duration`；APQ 扩展另引入 `go-viper/mapstructure/v2`；`google/uuid`、`hashicorp/golang-lru/v2`、`x/sync` 本仓库已有。`transport` 包里 WebSocket 与 POST 同包，只用 POST 也会把 `coder/websocket` 编进二进制（对 `graphql`、`executor`、`handler/transport`、`lru`、`errcode`、`complexity` 各包源码 import 的统计） | `opentracing-go`、`go.opentelemetry.io/otel`、`otel/trace`（[.mod](https://proxy.golang.org/github.com/graph-gophers/graphql-go/@v/v1.11.2.mod)） | 无 |
| 生成工具链进入 `go.sum` 的模块 | `urfave/cli/v3`、`goccy/go-yaml`、`golang.org/x/tools`、`google.golang.org/protobuf` 等 | 无 | 无 |
| 结论 | 唯一现实候选 | 可用但要自写 HTTP 传输 | 排除 |

gqlgen 文档里有一张[实现对比表](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/feature-comparison.md)，但它已过时（比如把 graph-gophers 的 mutation 标成 🚧 PR #182），本文不拿它作证据。

### A.2 与 chi / net/http 中间件的接法（gqlgen）

- `handler.NewDefaultServer` 已标 Deprecated，原文是 "not suitable for production use"。生产要用 `handler.New` 并逐个 `AddTransport`（[server.go](https://github.com/99designs/gqlgen/blob/v0.17.98/graphql/handler/server.go)）。`*handler.Server` 是 `http.Handler`，可以直接挂进 `Host.SetupRoutes` 里 `r.Route("/api", …)` 那棵受 `authGate` 保护的子树。
- **context 传递**：解析器拿到的是 `r.Context()` 派生的 ctx，`authGate` 写进去的 `userCtxKey`、`sessionCtxKey` 可以直接用。语言可以照 `requestContextWithLocale` 的做法放进 ctx。
- **两处现有机制不会自动生效**：
  - `adminResponseWriter` 这个「管理员」标记挂在 `ResponseWriter` 上，解析器看不到，要改成从 ctx 里的用户读角色。
  - gqlgen 自己序列化响应，不经过 `jsonResponse`，所以 `redactHostPaths` 不会执行。
- Cookie 会话与 CSRF 仍由 `authGate` 在进入 handler 之前处理（见 C 节）。

### A.3 错误模型

- 解析器直接返回 `error`，也可以用 `graphql.AddError` 追加多条，或者构造带 `Extensions` 的 `gqlerror.Error`（[errors.md](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/reference/errors.md)）。
- **默认行为是把错误原文发给客户端。** 文档原话："The assumption is that any error message returned here is appropriate for end users. If certain messages aren't safe, customise the error presenter." 本仓库已有约定：错误响应不带底层 SQL（`internal/api/SPEC.md`「MCP 与凭据管理」），所以必须用 `SetErrorPresenter` 统一改写，panic 另用 `SetRecoverFunc` 处理。
- graph-gophers 的做法是错误实现 `ResolverError` 接口、给出 `Extensions()`（[README](https://github.com/graph-gophers/graphql-go/blob/v1.11.2/README.md)「Custom Errors」）。

### A.4 dataloader 与 ADR-0014

- gqlgen 文档用 `vikstrous/dataloadgen` 演示 N+1 合批（[dataloaders.md](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/reference/dataloaders.md)）。这个库是 v0.0.10，最近发布 2025-08。graph-gophers 用 `SelectedFieldNames` 这类助手读子字段，按需裁剪 SQL。
- **推断：图式 schema 与 ADR-0014 的方向有张力。** ADR-0014 写的是「查询按搜索、列表、详情与统计等场景返回所需视图，保留批量 SQL、分页与缓存，不要求查询装载完整领域实体」，还写了「不……建立全站万能对象」。schema 有两种画法：
  - **按场景视图画**：根字段 `seriesContext(id)` 返回整份视图。这贴合 ADR-0014，但 GraphQL 按需选字段的收益很小。
  - **按实体图画**（Series → Books → Progress）：每层都要 dataloader，可遍历的范围也随之放大，这又直接加重 C 节说的字段级授权负担。

### A.5 复杂度、深度、内省、持久化查询

| | gqlgen | graph-gophers |
|---|---|---|
| 复杂度 | `extension.FixedComplexityLimit`，超限答 422 加 `COMPLEXITY_LIMIT_EXCEEDED`（[complexity.go](https://github.com/99designs/gqlgen/blob/v0.17.98/graphql/handler/extension/complexity.go)） | 无内置 |
| 深度 | **无内置**：`graphql/handler/extension` 下只有 `apq`、`complexity`、`introspection` 三个扩展 | `MaxDepth(n)`，默认 0 表示不限 |
| 查询长度 | `SetParserTokenLimit`，默认不限 | `MaxQueryLength(n)`，默认 0 表示不限 |
| 内省 | 执行器默认 `DisableIntrospection: true`，要显式 `Use(extension.Introspection{})` 才开；可以用 `AroundOperations` 按请求关（[introspection.md](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/reference/introspection.md)） | 默认开；`DisableIntrospection()` / `RestrictIntrospection(fn)` |
| 字段名提示 | `SetDisableSuggestion` 可以关掉 "Did you mean" | 未找到 |
| 持久化查询 | `extension.AutomaticPersistedQuery`：客户端第一次发 hash 加全文，服务端校验 sha256 后存起来（[apq.go](https://github.com/99designs/gqlgen/blob/v0.17.98/graphql/handler/extension/apq.go)）。**任何客户端都能登记任意查询，这不是白名单** | 未找到 |

推断：要做「受信文档」白名单，可以照 `AutomaticPersistedQuery` 的写法自己实现一个 `graphql.OperationParameterMutator`，用 `go:embed` 读入 codegen 产出的 `persisted-documents.json`（见 B.1），拒绝表外的查询。

### A.6 文件上传

`transport.MultipartForm` 实现了 graphql-multipart-request-spec，`MaxUploadSize` 和 `MaxMemory` 默认都是 32 MiB（[http_form_multipart.go](https://github.com/99designs/gqlgen/blob/v0.17.98/graphql/handler/transport/http_form_multipart.go)、[file-upload.md](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/reference/file-upload.md)）。推断：封面上传现在是一条 multipart REST 路由，改成 GraphQL 没有收益（见 E）。

### A.7 订阅传输

- **WebSocket**：经 `coder/websocket` 实现，支持 `graphql-ws` 与 `graphql-transport-ws` 两种子协议（[subscriptions.md](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/recipes/subscriptions.md)）。
- **SSE**（[sse.go](https://github.com/99designs/gqlgen/blob/v0.17.98/graphql/handler/transport/sse.go)）：
  - 只接受同时满足 `POST`、`Accept: text/event-stream`、`Content-Type: application/json` 的请求，即 graphql-sse 的「distinct connections mode」。
  - 帧格式是 `event: next` 加 `data: <ExecutionResult>`，结束时发 `event: complete`，心跳是 `: ping`。
  - 不写 `id:`。
  - 没有实现单连接模式那套 `PUT` 预约令牌。
- `NewDefaultServer` 的注释自己写着：HTTP/1.1 下每个浏览器最多 6 条连接，所以默认不启用 SSE。详见 F 节。

### A.8 与 sqlc 生成类型的配合

- gqlgen 可以用 `autobind` 把 GraphQL 类型绑到现有 Go 包（[config.md](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/config.md)）。但 `sql.Null*` 不会自动映射成可空标量，要么写自定义标量，要么先转成视图结构体。推断：这一步和 R 里「`readerBookResponse` 退场、改出具名视图」是同一份工作。
- **ID 的类型会牵动整个前端。** 规范规定 `Int` 是 32 位有符号整数，超界时 should 抛执行错误（§3.5.1）；`ID` 按字符串序列化（§3.5.5）。本仓库的主键是 SQLite int64，前端用 `number`，只有那处已知漂移 `Library.id: string` 例外。所以选哪个都有代价：
  - 选 `ID`：前端所有 id 都会变成 `string`；
  - 选 `Int`：理论上受 32 位上限约束；
  - 自定义 `Int64` 标量：生成的 TS 类型要另配映射。

---

## B. 浏览器客户端选项

### B.1 纯 fetch + GraphQL Code Generator（client preset）

- **生成物**：`documentMode: 'string'` 时，每个操作生成一个 `TypedDocumentString` 常量（继承 `String`，同时携带结果和变量的类型）。文档说明这个模式适用于「不需要在客户端用 AST」的场景（[preset-client.mdx「DocumentMode」](https://github.com/dotansimha/graphql-code-generator/blob/9ed9eb69dd993a85f7f914138ff5aa81d0875f58/website/content/plugins/presets/preset-client.mdx)）。运行时不需要任何 GraphQL 库；`@graphql-typed-document-node/core` 只提供类型。
- **官方示例自己包了一层 fetch。** codegen 的 [React Query 指南](https://github.com/dotansimha/graphql-code-generator/blob/9ed9eb69dd993a85f7f914138ff5aa81d0875f58/website/content/docs/guides/react-query.mdx)用一个 `execute(query, variables)` 函数包住 `fetch`。照抄就违反 web-platform 规格「不建立模仿 axios 返回形状的封装层」。
- **能不能守住「直接写 fetch」（推断）：能。** 每个调用处照旧写下面这些，`http.ts` 再按「只准备输入、检查响应」的口径加两个小工具就够了：
  - 照旧写 `fetch('/api/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() }, body: JSON.stringify({ query: SeriesContextDocument.toString(), variables }), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })`，再调 `throwIfNotOk`；
  - 第一个小工具检查 `errors` 并抛出带 `extensions.code` 的错误；
  - 第二个小工具是结果类型提取（`ResultOf<typeof Doc>`），只是类型。

  代价是每个调用处比 REST 多一段固定写法：请求体是 `{query, variables}`，结果是 `data` 或 `errors` 两分支。
- **`graphql()` 映射表不可 tree-shake。** 生成的 `gql.ts` 在注释里自己写着这张映射表 "is not tree-shakeable … not minifiable … does not support dead code elimination"，并且 "highly recommended to use the babel or swc plugin for production"（[示例生成物 gql.ts](https://github.com/dotansimha/graphql-code-generator/blob/9ed9eb69dd993a85f7f914138ff5aa81d0875f58/examples/persisted-documents-string-mode/src/gql/gql.ts)）。
  - 本仓库的 `@vitejs/plugin-react` 是 6.3.0，它把 `@rolldown/plugin-babel` 列为可选 peer，默认没有 Babel（[registry](https://registry.npmjs.org/@vitejs/plugin-react/6.3.0)）。要用 Babel 插件，就得加 `@rolldown/plugin-babel` 和 `@babel/core`。
  - 推断：不用 `graphql()`、直接 import 生成的 `XxxDocument` 常量可以绕开这个问题。但这些常量是没有 `/*#__PURE__*/` 标注的 `new TypedDocumentString(...)`，未用到的能不能被摇掉，未验证。这一点关系到首屏分包（`vite.config.ts` 的 `codeSplitting`）。
- **持久化文档**：`presetConfig.persistedDocuments: true` 会额外产出 `persisted-documents.json`，默认用 sha256。文档说它的用途之一是 "preventing the client from sending and executing arbitrary GraphQL operations"（同一页「Persisted Documents」）。
- **开发依赖**：`@graphql-codegen/cli` 8.0.0 有 35 个直接依赖，含 `@graphql-tools/*`、`@babel/generator`、`listr2`、`@inquirer/prompts` 等，peer 依赖 `graphql`。`engines.node >=22.18.0`，与本仓库的 `^26.13.1` 兼容。
- **另一条路 gql.tada**（1.11.6）：在 TS 类型层从 schema 推出结果类型，不生成文档文件；运行时带 `@0no-co/graphql.web`，其 README 称压缩后不到 4 kB。

### B.2 三个客户端库

| | urql 5 / @urql/core 6 | Apollo Client 4.3.8 | Relay 21 |
|---|---|---|---|
| 缓存 | 默认文档缓存：按「查询 + 变量」作键；mutation 结果里出现某个 `__typename`，就让含它的查询失效。空列表看不到 typename，要手工补 `additionalTypenames`。规范化缓存是可选的 Graphcache（[document-caching.md](https://github.com/urql-graphql/urql/blob/70626db68cd9bb04e7b3eced1fe7686b7df1f779/docs/basics/document-caching.md)） | 规范化 `InMemoryCache` | 规范化 store |
| 体积（来源） | 「10kB（含绑定 11kB）」，Graphcache 再加 8 kB：urql 自己的[对比页](https://github.com/urql-graphql/urql/blob/70626db68cd9bb04e7b3eced1fe7686b7df1f779/docs/comparison.md)，最后改动 2023-03-31，**厂商自述且已旧** | `ApolloClient + InMemoryCache + HttpLink` 的 production ESM 为 32,947 B（brotli）：Apollo 仓库的 [`.size-limits.json`](https://github.com/apollographql/apollo-client/blob/54577fd338f06beec120e31f8cc9985cc84d27a2/.size-limits.json)。测量时排除了 `optimism`、`@wry/*`、`graphql-tag`、`tslib` 等依赖，React hooks 另算（[`.size-limit.cjs`](https://github.com/apollographql/apollo-client/blob/54577fd338f06beec120e31f8cc9985cc84d27a2/.size-limit.cjs)） | 「45kB（含绑定 66kB）」：**这是竞品 urql 2023 年对比页里的二手数字** |
| 必需的额外依赖 | `wonka`、`@0no-co/graphql.web` | peer：`rxjs`（必需）、`graphql` | 构建期：`relay-compiler`，外加 Babel 插件（Vite 用 `vite-plugin-relay`，它的 peer 是 `babel-plugin-relay`）（[compiler.mdx](https://github.com/facebook/relay/blob/be3b2eeaa9623c67a2b76bcfab056fe9bc29955c/website/docs/getting-started/compiler.mdx)、[babel-plugin.mdx](https://github.com/facebook/relay/blob/be3b2eeaa9623c67a2b76bcfab056fe9bc29955c/website/docs/getting-started/babel-plugin.mdx)） |
| 对服务端的要求 | 无 | 规范化要靠 `__typename + id` | `Node` 接口加全局唯一 ID 和 `node(id:)` 根字段，以及 connection 分页（[GraphQL Server Specification](https://relay.dev/docs/guides/graphql-server-specification/)） |
| 与「直接写 fetch」 | 冲突：调用处换成 `useQuery` / `client.query` | 冲突 | 冲突最大：调用处换成 fragment 和编译产物 |

体积参照：首屏 JS 合计 596.47 kB，gzip 后 173.67 kB；去掉 axios 让 vendor chunk 的 gzip 小了 21.44 kB（`.scratch/web-platform/acceptance-18.md`）。上表任一个库都和刚省下的这笔同一量级或更大。本次没有用 bundlephobia 一类第三方测量。

### B.3 浏览器下限（ADR-0018）

- 四个方案都**没有**找到官方的浏览器支持声明（未找到）。Apollo 仓库根 `tsconfig.json` 是 `target: ESNext`；语法会被本仓库的 `build.target` 降级，API 不会。
- 粗查：在 `@apollo/client`、`@urql/core`、`urql`、`wonka`、`@0no-co/graphql.web`、`relay-runtime`、`react-relay`、`graphql-sse`、`rxjs`、`graphql` 的发行 JS 里，grep 了十种高于下限或下限上不可用的 API：`AbortSignal.any`、`Promise.withResolvers`、`Object.groupBy`、`Map.groupBy`、`Iterator.from`、`Promise.try`、`Set.prototype.union`、`requestIdleCallback`、`Symbol.dispose`、`structuredClone`。只在 Apollo 的 `link/http/BaseHttpLink.js` 里**注释中**出现过 `AbortSignal.any`。这只是粗查，不能代替评审。
- 纯 fetch + typed document 不引入任何新 API。

### B.4 对候选 4（取数生命周期）各解决多少

| 问题 | 纯 fetch + typed document | urql 文档缓存 | 规范化缓存（Apollo / Relay / Graphcache） |
|---|---|---|---|
| 迟到响应覆盖新视图 | 不解决，和 REST 一样要候选 4 的原语 | 解决（推断）：hook 订阅的是当前「查询 + 变量」对应的结果，旧变量的结果不会写到当前视图 | 解决（推断），同左 |
| 会话或身份切换后串数据 | 不解决 | 不自动解决：缓存跨身份存活，要按身份重建 client（可以挂在 `ApplicationSessionProvider` 的 keyed 实例上，推断） | 同左；Apollo 另有清空 store 的入口 |
| `refresh` 后失效重取 | 不解决 | 部分解决：可以对活动查询 `network-only` 重取；按作用域失效只能粗到 `__typename` 这一级 | 部分解决：按 `typename:id` 精确失效。但服务端 `refresh` 不带作用域（候选 5），精度仍受它限制 |
| 后台刷新冲掉未保存草稿、无限滚动累积页被覆盖（`research-server-split.md` §4 第 2 条） | 不解决 | 不解决；`cache-and-network` 可能更容易触发 | 不解决草稿问题。分页累积：urql 对比页把 Apollo 和 Graphcache 标为「需自写代码」，Relay 是一等支持，但要求服务端按 connection 规范分页 |

推断：候选 4 要的「世代、会话身份、水位订阅、中止分类」与协议无关。GraphQL 客户端把这些和缓存打包在一起卖，代价是推翻 fetch 决定。不换协议同样可以只做那个原语。

---

## C. CSRF 与鉴权

### C.1 规范与业界做法

- **GraphQL over HTTP 草案**：
  - §4.3："GET requests MUST NOT be used for executing mutation operations"，推荐答 405 并带 `Allow` 头。gqlgen 的 GET 传输对非 query 答的是 **406**，与草案略有出入（[http_get.go](https://github.com/99designs/gqlgen/blob/v0.17.98/graphql/handler/transport/http_get.go)）。
  - §6.2.3「Exercise caution」：`multipart/form-data` 和 `application/x-www-form-urlencoded` 可能被浏览器当成 "simple request" 而不发预检，从而暴露在 CSRF 下；`application/json` 跨域时一定会预检。草案以非规范性注记的形式提到了社区做法 `GraphQL-Require-Preflight` 头。
- **Apollo Server 的 `csrfPrevention`**：只有满足以下任一条件才执行操作——`Content-Type` 不是三种简单类型之一，或者带非空的 `X-Apollo-Operation-Name` / `Apollo-Require-Preflight`。它点名的威胁有两类：GET 一类简单请求造成的副作用（CSRF），以及只读查询的计时侧信道（XS-Search）（[Apollo 文档](https://www.apollographql.com/docs/apollo-server/security/cors#preventing-cross-site-request-forgery-csrf)）。

### C.2 现有 Cookie + `X-CSRF-Token` 怎么套

- `authGate` 对所有 POST、PUT、PATCH、DELETE 校验 `X-CSRF-Token`，只有 `isCsrfExempt`（`/reading-time`）例外。这比 Apollo 的检查更强。把 `/api/graphql` 挂在这棵子树下，以下请求都要带令牌，前端本来就持有令牌：
  - POST 发的查询；
  - multipart 上传；
  - SSE 订阅（POST）。
- GET 查询不校验 CSRF，与现在的 REST GET 一致。会话 Cookie 是 `SameSite=Lax`，跨站的子资源请求不带它（`internal/api/SPEC.md`「会话 Cookie 兼容」）。推断：GET 查询在 XS-Search 面上的暴露与现有 REST GET 相同，不会变大。

### C.3 按路径授权迁到解析器级意味着什么

`authGate` 现在按 `r.URL.Path` 判定，单一端点下各判定会这样变化：

| 现有判定 | 单一 `/api/graphql` 下会怎样 | 要改成什么（推断） |
|---|---|---|
| `authorize`：读方法放行，改写方法只给管理员，普通用户限 `isRegularWritablePath` | 普通用户的**每个 POST 都会被 403**，用 POST 发的 query 也一样 | `authGate` 对 `/api/graphql` 跳过 `authorize`，交给 GraphQL 层判定 |
| `isAdminOnlyPath`：`/api/system/`、`/api/users`、`/api/mcp/`、`/api/identification/`、迁移、外部库、`/api/books/duplicates`、`/api/browse-dirs` 连读取都只给管理员 | 失效 | 按根字段判定，相关类型上的字段也要判定 |
| `isRegularWritablePath`：进度、书签、阅读时长、系列短评、批量进度、登出、改密 | 失效 | 变成 Mutation 根字段的白名单 |
| `isPasswordChangeAllowedPath`：强制改密状态下只放行几个账户端点 | 失效 | 账户端点留在 REST；`MustChangePassword` 的用户直接拒绝整个 `/api/graphql` |
| `adminResponseWriter` + `redactHostPaths`：按 JSON 字段名（`path`、`library_path`、`book_path`、`external_path`）给非管理员置空，「新增端点默认就是安全的」 | 不再经过 `jsonResponse`，**净化不执行** | 用 gqlgen 的 `AroundFields` 中间件按字段名对非管理员置空，可以保住按名字 fail-closed 这一性质 |
| SSE `sseEvent.adminOnly` | 不适用 | 在订阅解析器里按 ctx 里的角色过滤 |

- **图可达性是新问题。** 路径模型只守入口：普通用户拿不到 `/api/books/duplicates`，就看不到 `file_hash` 加绝对路径。到了图里，只要 `Book` 类型带着这些字段，并且能从公开的 `series.books` 走到，入口守卫就挡不住，必须守到字段或类型这一级。
- **默认拒绝要自己写。** gqlgen 的 directive（如 `@hasRole`）是逐字段显式加的（[directives.md](https://github.com/99designs/gqlgen/blob/v0.17.98/docs/content/reference/directives.md)），忘了加就是放行。这与 `isAdminOnlyPath` 注释里那种 fail-closed 思路相反。推断：要保住默认拒绝，得用 `AroundRootFields` 查一张「根字段 → 所需角色」表，表里没有的一律拒绝；敏感字段再用 `AroundFields` 守。
- **测试面要重写。** `collection_authorization_test.go`、`bootstrap` 的 `TestPendingListAndDecisionsNeedAnAdministrator` 这类测试是逐路径断言的，要改成逐根字段、逐敏感字段断言。
- **不受影响的部分**：MCP、Mihon、OPDS、KOReader 各自的鉴权（ADR-0016、`internal/api/SPEC.md`「责任与入口」）。

---

## D. 错误模型 vs 候选 3

### D.1 规范

- **GraphQL 规范**（[September 2025 §7.1.6](https://spec.graphql.org/September2025/#sec-Errors)）：
  - 错误必须有 `message`；能定位时 should 带 `locations`；对应结果字段时 must 带 `path`。
  - `extensions` "is reserved for implementers to add additional information to errors however they see fit"。
  - "GraphQL services should not provide any additional entries to the error format"。
  - **规范不定义任何错误码**：`code` 只在示例里出现在 `extensions` 下，Counter Example 明确反对把 `code` 放在顶层。
  - 请求错误时 `data` 不得出现；执行错误产生部分数据。非空字段出错时向上冒泡到最近的可空父位置（§6.4.4）。
- **GraphQL over HTTP 草案**：
  - `application/json` 只为兼容旧客户端保留。
  - 用 `application/graphql-response+json` 时，请求错误答 4xx/5xx：解析失败 400，校验失败 422，不支持的 `Content-Type` 415。
  - 有 `data` 也有 `errors` 时，§5.4 写 "SHOULD reply with a 294 status code"，§5.4.1 却写执行错误时 "SHOULD respond with a status code of 200 OK"。工作草案前后不一致，294 也没有在 IANA 注册（§6.1）。
- **gqlgen 实际行为**：用 `application/json` 时，协议错误答 422，其余答 200；用 `graphql-response+json` 时，协议错误答 400，其余答 200。**不发 294**（`statusFor` / `statusForGraphQLResponse`）。

### D.2 套到候选 3

- **领域拒绝的状态码维度消失。** 同一个 `task.ErrLibraryUnavailable` 今天删除时答 409 `library_busy`、保存时答 503 `library_unavailable`；在 GraphQL 下两者都是 HTTP 200，区别只剩 `extensions.code`。这个分歧要靠目录决策解决，GraphQL 本身不会替你统一。
- **前端错误处理要改写。** `HttpError` / `throwIfNotOk` / `errorCode` / `getApiErrorMessage` 读的是 HTTP 状态码和响应体里的 `error`、`code`，换成 GraphQL 要改读 `errors[].extensions.code` 与 `errors[].message`。约 9 个按字符串分流的前端文件（评审候选 3）都要重写判断。会话过期的 401 仍由 `authGate` 在 GraphQL 之前答出，所以 `onUnauthorized` 不受影响。
- **单一翻译点。** gqlgen 的 `SetErrorPresenter` 是天然的唯一出口，可以在这里查一张「领域错误 → code + 文案键」表。R 把 `identificationRefusals` 推广到整个 api 包，得到的是同一张表，而且保留状态码；O 也一样，可以把每个状态码的响应写进 spec。
- **码进类型。** codegen 只给 `data` 生成类型，`extensions` 没有类型，所以「前端引用不存在的码就编译不过」在三条路线下都要自己导出码联合类型。推断：GraphQL 有一种独有做法，是把拒绝建模成结果联合类型（如 `LibraryDeleted | LibraryBusy`），codegen 会生成可辨识联合，码就进了类型。代价是每个 mutation 都要逐个建模。
- **本地化文案放哪。** error presenter 可以从 ctx 读语言（照 `requestContextWithLocale`），在服务端出本地化 `message`；也可以只发码，由前端 i18n 按码取文案。这个取舍与协议无关。现状是两者混用：`apiMessages` 约 99 个键，其余是硬编码英文。
- **部分数据是新的 UI 状态。** 一个页面查询可能拿到「部分字段为 null 加 errors」。推断：这可以按区块表达失败，正好对着 `research-server-split.md` §4 第 22 条「统计失败降成 0」；但每个页面都要处理这种新状态。

---

## E. HTTP 缓存与二进制

- **现状**：JSON 端点基本不用 HTTP 缓存。例外是配置读写用 `ETag` / `If-Match` 做乐观并发，不带时答 428（`controller_system_config.go`、`koreader_controller.go`），另有部分响应 `no-store`。二进制端点才是缓存大户：页图带弱 `ETag` 和 `Cache-Control: private, max-age=0, must-revalidate`、能答 304；缩略图和整书下载走 `http.ServeContent`，支持 Range（`research-server-split.md` §1.4）。
- **POST 查询失去 HTTP 缓存。** 推断：对本仓库的 JSON 损失很小，因为现在本来就没用。GET 加持久化 hash 能拿到稳定 URL，但 gqlgen 不会替你设 `Cache-Control` / `ETag`，要自己写中间件（推断）。配置的 `If-Match` 迁过去要改成 mutation 参数，428 的语义也随之改变。
- **必须留在 REST 的**：

| 端点 | 原因 |
|---|---|
| `/api/pages/{bookId}/{n}`、`/api/covers/*`、`/api/thumbnails/*`、`/api/books/{id}/file`、ComicInfo 下载 | 二进制、ETag/304、Range |
| 封面上传（multipart） | 改成 GraphQL multipart 没有收益；`authGate` 已要求 CSRF 头 |
| `/api/pages/{bookId}`（页清单 JSON）、`/api/book-info/{bookId}` | `web/public/sw.js` 的 `isReaderOfflineRequest` 按 URL 路径做离线回退，而且只处理 `GET`；Cache API 存不了 POST 请求 |
| `/api/books/{id}/reading-time` | `navigator.sendBeacon` 带不了自定义头（`isCsrfExempt`） |
| `/api/auth/*` | 涉及下发和清除 Cookie、公开路径（`isPublicAuthPath`）、强制改密白名单 |
| `/api/events` | 除非改成订阅，见 F |
| `/api/mihon/v1`、OPDS、KOReader、`/mcp` | 不在本次范围 |

---

## F. 订阅 vs 现有 SSE（候选 5）

- **现状**：
  - 每个身份作用域只开一条 `EventSource('/api/events')`。帧是只有 `data:` 的字符串协议：`refresh`、`run_snapshot:{json}`、`run_live:{json}`；另有 `refresh_thumbnails`，服务端会发，但没有消费者。
  - `RunPush{sequence, prev, run, live}` 靠 `prev` 串成全引擎唯一的投递链（`taskEngine` 的 `lastPushed`）。前端 `trackRunPush` 发现缺口就整份补拉。
  - 连接进入 CLOSED 后，`useEventStream` 按指数退避重连。
  - 服务端每 25 秒发一行 `: ping`，并发 `retry: 5000`；停机时先断 SSE（ADR-0014「SSE 在普通请求排空前结束」）。
- **graphql-sse 协议的两种模式**（[PROTOCOL.md](https://github.com/enisdenjo/graphql-sse/blob/v2.6.4/PROTOCOL.md)）：
  - **distinct connections**：每个操作一条 SSE 响应；校验错误也以 `next` 事件送出；结束时发 `complete`。
  - **single connection**：先用 `PUT` 换一个预约令牌（放在 `X-GraphQL-Event-Stream-Token` 头或 `token` 查询参数里），操作另走普通 HTTP 请求、答 202，结果从同一条流按 `extensions.operationId` 分发。
  - 协议**没有** `id:` 或 `Last-Event-ID` 的恢复语义（未找到）。它自己写明，非 HTTP/2 时 SSE 每浏览器每域名最多 6 条连接，Chrome 和 Firefox 都把这个问题标成 Won't fix。
- **套到本仓库**：
  - gqlgen 只实现了 distinct 模式，要求 POST 加自定义头，所以**不能用 `EventSource`**。客户端得用 fetch 读 `ReadableStream`，重连、退避、`retry` 全部手写，或者引入 `graphql-sse` 客户端（自测：包内只含 `createClient` 的 UMD 最小化版本，gzip 约 3.6 kB）。
  - 局域网明文 HTTP 是支持的部署方式（web-platform 规格「局域网明文 HTTP」；「内置 HTTPS」不在范围内），这时走 HTTP/1.1，每个订阅占一条连接，多个标签页共用 6 条的上限。推断：要用一个返回联合类型 `SessionEvent = Refresh | RunSnapshotPush | RunLivePush` 的订阅字段，才能维持「每标签一条连接」的现状。
  - **投递链只能原样当载荷字段搬过去。** `sequence` / `prev` 可以照搬成字段，缺口检测与整份补拉逻辑一点不少，没有任何收益。
  - 角色过滤要搬进订阅解析器；`sseBroker` 要改成给每个订阅者一个 channel。停机顺序（SSE 先于普通排空结束）要靠取消订阅 ctx 来保证（推断）。
- **替代**：
  - R：保留 `/api/events`，给帧加 SSE `event:` 名，载荷做成具名 Go 类型交给 tsgen 导出，`refresh` 带上作用域字段。这正是评审候选 5 的 Solution。
  - O：OpenAPI **3.2** 的 Media Type Object 新增了 `itemSchema`，能逐条描述 `text/event-stream`（[3.2.0「Special Considerations for Server-Sent Events」](https://github.com/OAI/OpenAPI-Specification/blob/3.2.0/versions/3.2.0.md)）。3.1 没有这个字段。`openapi-typescript` 的 README 只声明支持 3.0 和 3.1，对 3.2 的支持未找到。huma 的 `sse.Register` 能把「消息类型名 → Go 结构体」写进 OpenAPI（[huma SSE 文档](https://github.com/danielgtaylor/huma/blob/v2.41.0/docs/docs/features/server-sent-events-sse.md)）。
- **推断：SSE 留在 GraphQL 之外更合适。** 订阅化换来的只是「事件是具名类型」，R 也能做到；要付的代价是连接模型、重连和停机顺序三处重写。

---

## G. 逐候选对照表

R 指深化现有 REST + tsgen：路由登记具名视图，tsgen 从路由表取目标，导出错误码目录。O 指 OpenAPI 3.1（或 3.2）：Go 侧 code-first 或 spec-first，TS 侧只生成类型。

| 候选 | GraphQL | R | O |
|---|---|---|---|
| **01 读视图契约** | **解决**：迁过去的路由都有具名类型；空值原生可空，`{String, Valid}` 不再上线；codegen 按操作生成类型，手写的 Book 镜像退场；schema 与生成物漂移都能在 CI 变红。<br>**不解决**：119 处 map 字面量和 sqlc 行照样要改写成视图（工作量与 R 相同）；留在 REST 的那部分（E 节）仍要 R；id 用 `ID` 还是 `Int` 要另行决策。<br>**代价**：每条路由都要写 SDL + 解析器 + 前端操作 + 调用处 + 测试；授权模型重写（C 节）；新增 gqlgen 和 codegen 两条生成链 | **解决**：具名视图跟着路由登记；tsgen 目标从路由表推出；契约测试穿过 `SetupRoutes`；视图类型自己决定空值编码。<br>**不解决**：没有按字段选取；产物只有 TS；请求参数和请求体要额外扩展 tsgen 才能覆盖。<br>**代价**：低，无新依赖，可以按家庭渐进 | **解决**：与 R 相同，另外请求参数、请求体、状态码都进 spec，产物语言中立。<br>**不解决**：视图同样要先具名化；`sql.Null*` 推出来的仍是 `{String, Valid}`，要先换类型。<br>**代价**：中。code-first 可以用 `go.mod` 里已有的 `google/jsonschema-go`（推断）或 huma（handler 签名整体改写，且 go 指令要升到 1.26.10）；spec-first（oapi-codegen / ogen）要改造约 280 条路由。TS 侧加一个开发依赖 `openapi-typescript`（最近发布 2026-02） |
| **02 系列上下文** | **解决**：`volumes` 进类型。<br>**不解决**：前端可以干脆不选这个字段，按需选取反而让「不用服务端的分卷」更省事；删掉前端重算是前端自己的决定。<br>**代价**：同 01 的一片 | **解决**：同左，可以作为 01 的第一片（评审原话）。<br>**不解决**：同左。<br>**代价**：低 | 同 R |
| **03 拒绝目录** | **解决**：`SetErrorPresenter` 是唯一出口；结果联合类型能让码进类型（推断）。<br>**不解决**：规范没有码目录；HTTP 状态码维度消失；`extensions` 不进生成类型。<br>**代价**：前端 `HttpError` 体系和约 9 个分流文件改写；要处理部分数据 | **解决**：`identificationRefusals` 推广为全包一张表，码联合经 tsgen 导出，保留状态码。<br>**不解决**：文案放服务端还是客户端仍需决定。<br>**代价**：低，可以独立先做 | **解决**：同 R，并且每个状态码的响应体进 spec。<br>**不解决**：同 R。<br>**代价**：如果改用 RFC 9457 problem details（huma 默认），响应体从 `{error, code}` 变成 `{type, title, status, detail}`，前端小工具要跟着改 |
| **04 取数生命周期** | **解决**：只有引入 urql、Apollo、Relay 才部分解决（B.4）；纯 fetch 完全不解决。<br>**不解决**：草稿与后台刷新的冲突、会话切换都要自己处理。<br>**代价**：推翻 web-platform 的 fetch 决定，体积回涨 10–50 kB 量级 | 不涉及，原语独立做，协议无关 | 不涉及；`openapi-fetch` 是封装层，与 fetch 决定冲突，只用 `openapi-typescript` 的类型不冲突 |
| **05 SSE 事件目录** | **解决**：事件可以成为 schema 里的联合类型。<br>**不解决**：投递链与补拉不变；在 HTTP/1.1 上有连接数上限；不能用 `EventSource`；没有 `Last-Event-ID`。<br>**代价**：高：重写 broker、重连和停机顺序 | **解决**：事件目录变成具名类型交给 tsgen 导出；`refresh` 带作用域。<br>**不解决**：发布点要改为传结构，不再传字符串。<br>**代价**：低到中 | **解决**：同 R；用 3.2 的 `itemSchema` 能进 spec。<br>**不解决**：3.1 描述不了；TS 生成器对 3.2 的支持未找到。<br>**代价**：中 |

**第三参照：Connect RPC**（connect-go v1.21.1）。每个过程一条 URL（`/pkg.Service/Method`，以 POST 为主）。好处有几条：
- 按路径授权的现有思路可以保留；
- 只有标为 `NO_SIDE_EFFECTS` 的过程才能用 GET；
- 错误码是固定的 16 个（`not_found`、`unavailable` 等），各自映射到 HTTP 状态；
- 服务端流在 HTTP/1.1 上可用（[协议文档](https://connectrpc.com/docs/protocol/)）。

代价是要引入 protobuf 和 buf 工具链，前端要加 `@connectrpc/connect-web` 与 `@bufbuild/protobuf` 运行时，与「直接写 fetch」冲突；`.proto` 本身对原生 Go 客户端最友好。本文不展开。

---

## H. 迁移路径与成本

- **共存方式**：把 `/api/graphql` 挂进 `Host.SetupRoutes` 那棵 `authGate` 子树，`authGate` 对它特判（C.3）。REST 长期保留：E 节那批端点永远不迁，所以双栈是终态，不是过渡态。
- **按功能分批**：
  - 推断：顺序可以照评审的建议，从系列上下文这一片开始，按 HTTP 家庭推进（`ReaderHTTP` → `organizationHTTP` → 管理家庭）。gqlgen 支持把 schema 拆成多个 `.graphqls` 文件，可以按家庭各管一份。
  - 规模参照（评审与 `research-server-split.md` 的数字）：约 280 条路由，其中 JSON 响应 251 处；前端 35 条路由、208 处 `fetch`。
  - 每条路由要做的事：SDL 类型、解析器（包一层现有查询或用例）、前端操作文档、调用处、测试。
- **测试面**：
  - 后端：gqlgen 有 `client` 包，可以在进程内对 handler 发查询，注释写明 "Not for production use"（[client.go](https://github.com/99designs/gqlgen/blob/v0.17.98/client/client.go)）；也可以直接调解析器方法。现有后端测试有 361 处直接调 handler（评审数字），迁移时要改写；授权测试要从逐路径改为逐字段（C.3）。
  - 前端：约 100 个测试文件引用 `fetchStub`（`grep -l fetchStub web/src`），断言的是 URL 与请求体。GraphQL 之后 URL 恒为 `/api/graphql`，断言要改为操作名加变量，需要一个懂 GraphQL 的 stub。`fetchStub` 现有的 CSRF 头与语言头默认检查可以沿用（推断）。
- **CI 漂移检查**：现在 `scripts/check.sh` 有一步 `tsgen drift`（`go run ./cmd/tsgen` 后对 `web/src/api/generated.ts` 做 git diff）。GraphQL 之后会有三条生成链并存，各要一步漂移检查：
  - gqlgen：`generated.go`、`models_gen.go`；
  - graphql-codegen：`web/src/gql/`；
  - tsgen：留给 REST 剩余部分和 SSE 载荷。

  schema 文件本身也要入库。
- **依赖、许可与审计**：
  - `LICENSES/manifest.json` 的 `inputs` 就是 `go.mod`、`go.sum`、`web/package.json`、`web/package-lock.json`，任一变动 `scripts/check-license-notices.py` 都会报 "dependencies changed; review and refresh notices"。
  - Go 运行时新增 `gqlgen`、`gqlparser/v2`、`agnivade/levenshtein`（MIT）、`coder/websocket`（ISC）、`sosodev/duration`（MIT），用 APQ 还要加 `go-viper/mapstructure/v2`（MIT）。生成工具的依赖也会进 `go.sum`。
  - npm 开发依赖新增 codegen CLI（35 个直接依赖）和 `graphql`，都会进 `package-lock.json`，`web/README.md` 要求升级后重新审计、复核安全 override。运行时依赖在 string 模式下为零，用 urql 或 Apollo 则另加。
- **R 和 O 的同项成本**：
  - R 没有新依赖，工作量是路由登记助手、扩展 tsgen、写契约测试。
  - O 的 code-first 若用已有的 `jsonschema-go`，Go 侧也没有新依赖（推断），TS 侧加 `openapi-typescript`；若用 huma，要改写 handler 签名并升级 go 指令。

---

## I. 安全

| 风险 | gqlgen 的现状 | 要做的配置 |
|---|---|---|
| 深度和复杂度放大 | 只有复杂度扩展，没有深度上限 | 用 `FixedComplexityLimit` 并给列表字段配乘数；深度要自己写或另引第三方扩展 |
| 批量查询 | POST 体解码成单个 `RawParams`，JSON 数组式的批量会解码失败，答 400（从 [http_post.go](https://github.com/99designs/gqlgen/blob/v0.17.98/graphql/handler/transport/http_post.go) 推断）；同一文档里的别名放大仍然可行 | 靠复杂度上限兜住 |
| 生产内省 | 默认关闭 | 不要 `Use(extension.Introspection{})`；另用 `SetDisableSuggestion(true)` 关掉 "Did you mean" 对字段名的泄露 |
| 请求体大小 | POST 和 SSE 传输都 `io.ReadAll`，没有上限；解码失败时把整个请求体回显进错误消息；SSE 传输出错时用 `log.Printf`，绕过了本仓库的 slog 约定 | 在路由上包 `http.MaxBytesReader`；用 `SetParserTokenLimit` 限制词法单元数 |
| 错误泄露 | 默认把 `err.Error()` 原样发出 | 必配 `SetErrorPresenter` |
| 任意查询 | APQ 不是白名单 | 推断：用 codegen 的 `persistedDocuments` 加一个自写的 `OperationParameterMutator` 做受信文档；代价是原生客户端的操作也得登记 |

暴露面（推断）：`/api/graphql` 挂在 `authGate` 后面，首启前答 401，平时只有登录用户（含普通用户）能发查询，风险主要来自普通账号和被盗会话，而不是匿名公网。graph-gophers 自带 `MaxDepth`、`MaxQueryLength`、`MaxParallelism`、`OverlapValidationLimit`，但没有复杂度上限，内省默认开启。

---

## 给 grilling 的开放问题

1. **要解决的是契约漂移还是按需取数？** 只要漂移在 CI 变红，R（或 O）就够了，GraphQL 的重写成本换不来额外收益；要客户端按字段选取，才只有 GraphQL 能给。
2. **授权是否从按路径改成按根字段加按字段？** 改，就要长期维护两套授权：REST 剩余端点按路径，GraphQL 按字段。还得自己写默认拒绝的中间件，才能保住 fail-closed。不改，GraphQL 就无从谈起。
3. **「调用处直接写 fetch」还是不是硬约束？** 是，GraphQL 对候选 4 毫无帮助，只剩契约收益；不是，就推翻 web-platform 刚落地的决定，体积回涨 10–50 kB 量级，而且同样的收益也能用协议无关的方案拿到。
4. **schema 按场景视图画还是按实体图画？** 按视图画贴合 ADR-0014，但 GraphQL 的收益小；按实体图画要 dataloader，可遍历面扩大，与 ADR-0014「不建全站万能对象」冲突。
5. **错误保留 HTTP 状态码语义（R/O），还是迁到 `extensions.code` 或结果联合（GraphQL）？** 迁移要改写 `HttpError` 体系，还要接受部分数据这种新状态；保留则候选 3 可以独立先做。
6. **SSE 订阅化，还是留在 GraphQL 之外只做类型化？** 订阅化要面对 HTTP/1.1 的连接上限、放弃 `EventSource`、重写停机顺序；留在外面就是候选 5 的原方案。
7. **id 用 `ID`、`Int` 还是自定义 `Int64`？** `ID` 让前端所有 id 变成 string，`Int` 受 32 位约束，自定义标量要额外配类型映射。
8. **原生客户端要不要语言中立的契约产物？** 要，O 比 R 多一份可生成 Go 客户端的 spec，GraphQL 的 Go 客户端生成器则更新迟缓；不要，R 就够了。若要描述 SSE，还得选 OpenAPI 3.2，可 TS 生成器对 3.2 的支持未找到。
9. **是否接受受信文档白名单？** 接受，安全面最小、内省和复杂度的担忧大减，但每个客户端的操作都要登记；不接受，就要靠复杂度、深度、体积等多项限制兜底。
10. **迁移范围是全部 JSON 路由，还是只有新功能？** 全量迁移意味着 200 多条路由和约 100 个前端测试文件改写；只迁新功能则意味着永久双栈，契约问题在老路由上依旧，还得靠 R 解决。

---

## 附：未查清或有限制的地方

- 没有搭原型，也没有构建、测试或测量体积。客户端体积全部引自官方或厂商自述，urql 对比页是 2023 年的；Relay 的数字是竞品转述的。
- `graphql()` 映射表的替代写法（直接 import 生成的 Document 常量）在 Rolldown 下能否被 tree-shake，没有验证。
- 浏览器 API 的兼容性只用 grep 粗查了十种 API，不能代替逐库评审。
- gqlgen 运行时依赖是按 import 语句统计的，没有对一个真实模块跑 `go list -deps` 核对。
- 「受信文档」的 gqlgen 扩展、按字段名净化的 `AroundFields` 中间件、单订阅联合类型这三处都是推断，没有写代码验证。
