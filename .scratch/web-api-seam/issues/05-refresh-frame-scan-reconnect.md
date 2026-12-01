# 05: refresh:{json} 帧、扫描完成刷新与重连补拉

**What to build:** 管理员扫描完一个资料库后，读者正在看的书架会自己出现新书。网络断开又恢复后，书架和系列页会自己刷新，补上断线期间漏掉的改动。

刷新帧从裸字符串 `refresh` 改为带作用域载荷的 `refresh:{json}`。事件名与区域取值成为生成的类型。本票先让所有现有的刷新发布点改为发有类型的全局刷新，扫描完成这一处带上作用域；其余发布点的作用域由 06 补上。

上下文见本目录 `spec.md`「事件目录与刷新作用域」。

**Blocked by:** 02

**Status:** ready-for-agent

- [x] 帧格式为 `refresh:{json}`，载荷 `{areas?, library_id?, series_id?}`；不带任何作用域即全局刷新。沿用现有的 `data:` 前缀约定。
- [x] 区域取值（catalog、collections、organize、reviews、stats、reading-lists）与事件名（`refresh`、`run_snapshot`、`run_live`）由 tsgen 生成字面量联合；前端的区域类型改用生成类型。
- [x] 各 application 包的 `Effects{Publish func(string)}` 改为接收有类型的刷新事件；本票里现有 `refresh` 发布点一律发全局刷新。
- [x] 扫描完成发 `refresh`，带库 ID 与 catalog、stats 两个区域。扫描写入回调的签名改为带上库 ID；原本挂在批事件上的统计失效与预热照常保留。
- [x] 删除没有消费者的帧：`batch_inserted`、`refresh_thumbnails`、`hot_reload:`，以及（用户追加）`thumbnail_updated`。
- [x] 会话把 `refresh:{json}` 解码成前端的 `LibraryChange`（`library_id` 与 `series_id` 映射到前端字段），交给 `invalidateLibrary`。
- [x] 重连时，所有用户都做一次全量目录失效；管理员的运行恢复照旧。
- [x] 运行推送的帧与投递链（`prev`）不变，有测试证明。
- [x] 后端测试经 `/api/events` 订阅，断言：扫描完成收到带库 ID 的刷新帧；三种死帧不再出现；运行推送帧不变。
- [x] 前端会话测试（EventSource 桩）断言：
  - 带作用域的帧只推进命中的水位；
  - 不带作用域时全量失效；
  - 重连时非管理员也全量失效。
- [x] CHANGELOG 记两条：扫描完成后页面自动刷新；断线重连后自动补拉。另给写 `/api` 脚本的人记一条：刷新帧改为 `refresh:{json}`。
- [x] 门禁通过：`go test ./...`、`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh --stress`。

## Comments

- 2026-12-01 用户决定：第四种没有消费者的帧 `thumbnail_updated`（扫描器生成封面后经 `onBatchIngested` 发出）一并删除，测试里与另外三种死帧一起断言不再出现。
